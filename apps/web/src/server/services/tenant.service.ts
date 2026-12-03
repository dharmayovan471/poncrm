import { randomBytes } from 'node:crypto';
import { and, asc, count, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { db, roles, subscriptionPlans, tenants, userRoles, users, warehouses } from '../db';
import {
  DEFAULT_TENANT_MODULES,
  MANUFACTURING_ONLY_WAREHOUSE_TYPES,
  SYSTEM_ROLES,
  type CreateTenantInput,
  type TenantListQuery,
  type UpdateBusinessTypeInput,
  type UpdateTenantInput,
} from '@pon/shared';
import { generateTenantCode } from '../auth/tenant-code';
import { hashPassword } from '../auth/password';
import { resetFailedAttempts } from '../auth/lockout';
import { revokeAllSessionsForUser } from '../auth/tokens';
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/http';
import { requestPasswordReset } from './auth.service';

export async function listTenants(query: TenantListQuery) {
  const conditions = [];
  if (query.search) {
    conditions.push(
      or(ilike(tenants.companyName, `%${query.search}%`), ilike(tenants.tenantCode, `%${query.search}%`), ilike(tenants.email, `%${query.search}%`)),
    );
  }
  if (query.status) {
    conditions.push(eq(tenants.status, query.status));
  }
  const where = conditions.length ? and(...conditions) : undefined;

  const sortColumn = { companyName: tenants.companyName, createdAt: tenants.createdAt, status: tenants.status, tenantCode: tenants.tenantCode }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(tenants)
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(tenants).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;

  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getTenantById(id: string) {
  const tenant = await db.query.tenants.findFirst({ where: eq(tenants.id, id) });
  if (!tenant) throw new NotFoundError('Tenant');
  return tenant;
}

/**
 * Tenant-admin self-service (distinct from the platform-admin `updateTenant`
 * above): switching to TRADING drops Manufacturing-only warehouse types
 * (RAW_MATERIAL/WIP) from the picker going forward. If warehouses of those
 * types already exist, this warns instead of silently hiding them — the
 * caller must resubmit with `confirmed: true` to proceed. Existing
 * warehouses of the dropped type are never deactivated or hidden.
 */
export async function updateTenantBusinessType(tenantId: string, userId: string, input: UpdateBusinessTypeInput) {
  const user = await db.query.users.findFirst({ where: and(eq(users.id, userId), eq(users.tenantId, tenantId)) });
  if (!user?.isTenantAdmin) throw new ForbiddenError('TENANT_ADMIN_ONLY');

  const isDroppingManufacturingTypes = input.businessType === 'TRADING';
  if (isDroppingManufacturingTypes && !input.confirmed) {
    const affected = await db
      .select({ count: count() })
      .from(warehouses)
      .where(and(eq(warehouses.tenantId, tenantId), inArray(warehouses.warehouseType, MANUFACTURING_ONLY_WAREHOUSE_TYPES)));
    const total = affected[0]?.count ?? 0;
    if (total > 0) {
      throw new ConflictError(
        `${total} existing warehouse(s) use a Manufacturing-only type. They will stay exactly as they are, but new warehouses of that type won't be offered. Resubmit with confirmed: true to proceed.`,
      );
    }
  }

  const [updated] = await db
    .update(tenants)
    .set({ businessType: input.businessType, updatedBy: userId, updatedAt: new Date() })
    .where(eq(tenants.id, tenantId))
    .returning();
  return updated!;
}

export async function createTenant(input: CreateTenantInput, createdBy: string) {
  const existingEmail = await db.query.tenants.findFirst({ where: eq(tenants.email, input.email) });
  if (existingEmail) throw new ConflictError('A tenant with this email already exists');

  const tenantCode = await generateTenantCode();

  const [tenant] = await db
    .insert(tenants)
    .values({
      tenantCode,
      companyName: input.companyName,
      legalName: input.legalName,
      email: input.email,
      mobile: input.mobile,
      addressLine1: input.addressLine1,
      addressLine2: input.addressLine2,
      country: input.country,
      state: input.state,
      city: input.city,
      postalCode: input.postalCode,
      taxGstNumber: input.taxGstNumber,
      currency: input.currency,
      timezone: input.timezone,
      subscriptionPlanId: input.subscriptionPlanId,
      subscriptionStartDate: input.subscriptionStartDate,
      subscriptionExpiryDate: input.subscriptionExpiryDate,
      logoUrl: input.logoUrl,
      primaryContactName: input.primaryContactName,
      primaryContactEmail: input.primaryContactEmail,
      primaryContactPhone: input.primaryContactPhone,
      maxUsers: input.maxUsers,
      enabledModules: [...DEFAULT_TENANT_MODULES],
      status: 'ACTIVE',
      createdBy,
    })
    .returning();

  if (!tenant) throw new Error('Failed to create tenant');

  // Admin gets an unusable random password hash; they set their own via the reset-password email.
  const placeholderPassword = randomBytes(32).toString('hex');
  const [admin] = await db
    .insert(users)
    .values({
      tenantId: tenant.id,
      email: input.adminEmail,
      passwordHash: await hashPassword(placeholderPassword),
      firstName: input.adminFirstName,
      lastName: input.adminLastName,
      isTenantAdmin: true,
      createdBy,
    })
    .returning();
  if (!admin) throw new Error('Failed to create tenant admin user');

  // Grants every current permission via the system Tenant Admin role — without this,
  // requirePermission() would 403 every tenant-scoped action for this user.
  const tenantAdminRole = await db.query.roles.findFirst({ where: eq(roles.code, SYSTEM_ROLES.TENANT_ADMIN) });
  if (tenantAdminRole) {
    await db.insert(userRoles).values({ userId: admin.id, roleId: tenantAdminRole.id });
  }

  await requestPasswordReset(input.adminEmail);

  return tenant;
}

export async function updateTenant(id: string, input: UpdateTenantInput, updatedBy: string) {
  const existing = await getTenantById(id);
  const [updated] = await db
    .update(tenants)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(eq(tenants.id, id))
    .returning();
  return { before: existing, after: updated! };
}

export async function changeTenantStatus(id: string, status: 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED', updatedBy: string) {
  const existing = await getTenantById(id);
  const [updated] = await db
    .update(tenants)
    .set({ status, updatedBy, updatedAt: new Date(), ...(status === 'ARCHIVED' ? { deletedAt: new Date() } : {}) })
    .where(eq(tenants.id, id))
    .returning();
  return { before: existing, after: updated! };
}

export async function resetTenantAdminPassword(tenantId: string) {
  const admin = await db.query.users.findFirst({ where: and(eq(users.tenantId, tenantId), eq(users.isTenantAdmin, true)) });
  if (!admin) throw new NotFoundError('Tenant admin user');
  await revokeAllSessionsForUser('TENANT_USER', admin.id);
  await requestPasswordReset(admin.email);
  return admin;
}

/** Directly sets the tenant admin's password (as opposed to emailing a reset link). */
export async function setTenantAdminPassword(tenantId: string, newPassword: string) {
  const admin = await db.query.users.findFirst({ where: and(eq(users.tenantId, tenantId), eq(users.isTenantAdmin, true)) });
  if (!admin) throw new NotFoundError('Tenant admin user');

  const passwordHash = await hashPassword(newPassword);
  await db.update(users).set({ passwordHash }).where(eq(users.id, admin.id));
  await resetFailedAttempts('TENANT_USER', admin.id);
  await revokeAllSessionsForUser('TENANT_USER', admin.id);

  return admin;
}

export async function assignPlan(id: string, subscriptionPlanId: string, startDate: string, expiryDate: string, updatedBy: string) {
  const plan = await db.query.subscriptionPlans.findFirst({ where: eq(subscriptionPlans.id, subscriptionPlanId) });
  if (!plan) throw new NotFoundError('Subscription plan');

  const existing = await getTenantById(id);
  const [updated] = await db
    .update(tenants)
    .set({ subscriptionPlanId, subscriptionStartDate: startDate, subscriptionExpiryDate: expiryDate, updatedBy, updatedAt: new Date() })
    .where(eq(tenants.id, id))
    .returning();
  return { before: existing, after: updated! };
}

export async function setTenantLimits(id: string, maxUsers: number, updatedBy: string) {
  const existing = await getTenantById(id);
  const [updated] = await db
    .update(tenants)
    .set({ maxUsers, updatedBy, updatedAt: new Date() })
    .where(eq(tenants.id, id))
    .returning();
  return { before: existing, after: updated! };
}

export async function setTenantModules(id: string, enabledModules: string[], updatedBy: string) {
  const existing = await getTenantById(id);
  const [updated] = await db
    .update(tenants)
    .set({ enabledModules, updatedBy, updatedAt: new Date() })
    .where(eq(tenants.id, id))
    .returning();
  return { before: existing, after: updated! };
}

export async function listSubscriptionPlans() {
  return db.query.subscriptionPlans.findMany({ where: eq(subscriptionPlans.isActive, true) });
}
