import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Load env vars BEFORE importing ./client (which reads DATABASE_URL at module-eval time).
// Using dynamic imports below to guarantee this runs first despite ESM import hoisting.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, '../../../apps/web/.env.local') });

async function main() {
  const { PERMISSION_CATALOG, SYSTEM_ROLES } = await import('@pon/shared');
  const { db, pool } = await import('./client');
  const {
    permissions,
    platformUsers,
    subscriptionPlans,
    roles,
    rolePermissions,
    userRoles,
    users,
    tenants,
    leadSources,
    leadStatuses,
    leadStages,
    leadTemperatures,
    customerTypes,
    industries,
    activityTypes,
    lostReasons,
    productTypes,
    campaignTypes,
    marketingChannels,
    countries,
    states,
  } = await import('./schema');
  const { CRM_DEFAULTS } = await import('./crm-defaults');
  const { COUNTRIES, INDIA_STATES, INDIA_UNION_TERRITORIES } = await import('./geo-defaults');
  const { eq, and, isNull } = await import('drizzle-orm');
  const argon2 = (await import('argon2')).default;

  async function seedPermissions() {
    for (const permission of PERMISSION_CATALOG) {
      const existing = await db.query.permissions.findFirst({ where: eq(permissions.code, permission.code) });
      if (!existing) {
        await db.insert(permissions).values(permission);
      }
    }
    console.log(`Seeded ${PERMISSION_CATALOG.length} permissions.`);
  }

  /**
   * Every tenant admin gets a system role holding the entire permission
   * catalog. Without this, requirePermission() would 403 every tenant-scoped
   * action for the very user who is supposed to administer the tenant.
   */
  async function seedTenantAdminRole() {
    let role = await db.query.roles.findFirst({ where: eq(roles.code, SYSTEM_ROLES.TENANT_ADMIN) });
    if (!role) {
      [role] = await db
        .insert(roles)
        .values({ tenantId: null, code: SYSTEM_ROLES.TENANT_ADMIN, name: 'Tenant Admin', isSystem: true })
        .returning();
      console.log('Seeded system role: TENANT_ADMIN');
    }
    if (!role) throw new Error('Failed to seed TENANT_ADMIN role');

    const allPermissions = await db.query.permissions.findMany();
    const existingLinks = await db
      .select({ permissionId: rolePermissions.permissionId })
      .from(rolePermissions)
      .where(eq(rolePermissions.roleId, role.id));
    const linkedIds = new Set(existingLinks.map((l) => l.permissionId));

    const toLink = allPermissions.filter((p) => !linkedIds.has(p.id));
    if (toLink.length > 0) {
      await db.insert(rolePermissions).values(toLink.map((p) => ({ roleId: role.id, permissionId: p.id })));
      console.log(`Linked ${toLink.length} permission(s) to TENANT_ADMIN role.`);
    }

    return role;
  }

  /** Backfills any existing tenant-admin user (e.g. from before this role existed) with the role. */
  async function backfillTenantAdmins(tenantAdminRoleId: string) {
    const admins = await db.query.users.findMany({ where: eq(users.isTenantAdmin, true) });
    let backfilled = 0;
    for (const admin of admins) {
      const existingLink = await db.query.userRoles.findFirst({
        where: and(eq(userRoles.userId, admin.id), eq(userRoles.roleId, tenantAdminRoleId)),
      });
      if (!existingLink) {
        await db.insert(userRoles).values({ userId: admin.id, roleId: tenantAdminRoleId });
        backfilled++;
      }
    }
    if (backfilled > 0) console.log(`Backfilled TENANT_ADMIN role onto ${backfilled} existing tenant admin(s).`);
  }

  async function seedDefaultPlan() {
    const existing = await db.query.subscriptionPlans.findFirst({ where: eq(subscriptionPlans.code, 'STARTER') });
    if (existing) return existing;
    const [plan] = await db
      .insert(subscriptionPlans)
      .values({
        code: 'STARTER',
        name: 'Starter',
        description: 'Default starter plan',
        priceMonthly: '0',
        priceYearly: '0',
        maxUsers: 10,
        maxStorageGb: 5,
        enabledModules: ['CRM', 'PURCHASE', 'INVENTORY'],
        isActive: true,
      })
      .returning();
    console.log('Seeded default subscription plan: STARTER');
    return plan;
  }

  async function seedBootstrapSuperAdmin() {
    const email = process.env.SEED_SUPER_ADMIN_EMAIL ?? 'superadmin@pon.local';
    const password = process.env.SEED_SUPER_ADMIN_PASSWORD ?? 'ChangeMe123!';

    const existing = await db.query.platformUsers.findFirst({ where: eq(platformUsers.email, email) });
    if (existing) {
      console.log(`Super admin ${email} already exists, skipping.`);
      return;
    }

    const passwordHash = await argon2.hash(password);
    await db.insert(platformUsers).values({
      email,
      passwordHash,
      fullName: 'Super Admin',
      isActive: true,
    });
    console.log(`Seeded bootstrap Super Admin: ${email} / ${password} (change this password immediately)`);
  }


  /**
   * Seeds every tenant with the default CRM masters.
   *
   * Idempotent per (tenant, code): a tenant that has renamed "New" to
   * "Fresh Enquiry" keeps their name, because the row already exists under
   * code NEW and is left alone. Only genuinely missing codes are inserted.
   */
  async function seedCrmMasters() {
    const tables = {
      leadSources,
      leadStatuses,
      leadStages,
      leadTemperatures,
      customerTypes,
      industries,
      activityTypes,
      lostReasons,
      productTypes,
      campaignTypes,
      marketingChannels,
    };

    const allTenants = await db.select({ id: tenants.id }).from(tenants);
    let inserted = 0;

    for (const tenant of allTenants) {
      for (const [key, rows] of Object.entries(CRM_DEFAULTS)) {
        const table = tables[key as keyof typeof tables];
        const existing = await db
          .select({ code: table.code })
          .from(table)
          .where(eq(table.tenantId, tenant.id));
        const taken = new Set(existing.map((r) => r.code));

        const missing = rows.filter((row) => !taken.has(row.code));
        if (missing.length === 0) continue;

        await db.insert(table).values(
          missing.map((row) => ({
            tenantId: tenant.id,
            code: row.code,
            name: row.name,
            description: row.description,
            sortOrder: row.sortOrder,
            isSystem: true,
            ...(row.behaviour ? { behaviour: row.behaviour } : {}),
            ...(row.probabilityPercent ? { probabilityPercent: row.probabilityPercent } : {}),
            ...(row.colour ? { colour: row.colour } : {}),
            ...(row.isDefault ? { isDefault: row.isDefault } : {}),
            ...(row.consentChannel ? { consentChannel: row.consentChannel } : {}),
          })),
        );
        inserted += missing.length;
      }
    }

    if (inserted > 0) console.log(`Seeded ${inserted} CRM master row(s) across ${allTenants.length} tenant(s).`);
    else console.log(`CRM masters already present for ${allTenants.length} tenant(s).`);

    // Channels seeded before consent existed carry a null mapping. Topped up by
    // code, and only where it is still null, so a tenant that deliberately
    // cleared one is left alone.
    let mapped = 0;
    for (const row of CRM_DEFAULTS.marketingChannels) {
      if (!row.consentChannel) continue;
      const updated = await db
        .update(marketingChannels)
        .set({ consentChannel: row.consentChannel })
        .where(and(eq(marketingChannels.code, row.code), isNull(marketingChannels.consentChannel)))
        .returning({ id: marketingChannels.id });
      mapped += updated.length;
    }
    if (mapped > 0) console.log(`Mapped ${mapped} marketing channel(s) onto their consent channel.`);
  }

  /** Global reference data — no tenantId, one copy for the whole platform. */
  async function seedGeoData() {
    const existingCountries = await db.select({ code: countries.code }).from(countries);
    const existingCodes = new Set(existingCountries.map((c) => c.code));
    const missingCountries = COUNTRIES.filter((c) => !existingCodes.has(c.code));
    if (missingCountries.length > 0) {
      await db.insert(countries).values(missingCountries);
      console.log(`Seeded ${missingCountries.length} countr${missingCountries.length === 1 ? 'y' : 'ies'}.`);
    }

    const india = await db.query.countries.findFirst({ where: eq(countries.code, 'IN') });
    if (india) {
      const existingStates = await db.select({ name: states.name }).from(states).where(eq(states.countryId, india.id));
      const takenNames = new Set(existingStates.map((s) => s.name));
      const allIndiaStates = [...INDIA_STATES, ...INDIA_UNION_TERRITORIES];
      const missingStates = allIndiaStates.filter((name) => !takenNames.has(name));
      if (missingStates.length > 0) {
        await db.insert(states).values(missingStates.map((name) => ({ countryId: india.id, name })));
        console.log(`Seeded ${missingStates.length} Indian state(s)/UT(s).`);
      }
    }
  }

  await seedPermissions();
  await seedDefaultPlan();
  await seedBootstrapSuperAdmin();
  const tenantAdminRole = await seedTenantAdminRole();
  await backfillTenantAdmins(tenantAdminRole.id);
  await seedCrmMasters();
  await seedGeoData();
  await pool.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
