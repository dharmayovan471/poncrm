/**
 * Creates a deliberately under-privileged tenant user, so the frontend RBAC
 * layer can be tested against a real reduced permission set rather than a mock.
 *
 * Idempotent: re-running refreshes the role's permissions and leaves the user
 * alone. Safe to run against the verification tenant repeatedly.
 */
import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, '../../apps/web/.env.local') });

const TENANT_CODE = 'TCP-950869';
const EMAIL = 'viewer@verify-co.test';
const PASSWORD = 'Viewer2026!Pass';

/** Enough to read campaigns and nothing else — no create, no segments, no consent. */
const GRANTED = ['CAMPAIGN_VIEW', 'LEAD_VIEW', 'CRM_MASTER_VIEW'];

async function main() {
  const { db, pool } = await import('./src/client');
  const { permissions, rolePermissions, roles, tenants, userRoles, users } = await import('./src/schema');
  const { and, eq, inArray } = await import('drizzle-orm');
  const argon2 = (await import('argon2')).default;

  const tenant = await db.query.tenants.findFirst({ where: eq(tenants.tenantCode, TENANT_CODE) });
  if (!tenant) throw new Error(`Tenant ${TENANT_CODE} not found`);

  let role = await db.query.roles.findFirst({
    where: and(eq(roles.code, 'CAMPAIGN_VIEWER'), eq(roles.tenantId, tenant.id)),
  });
  if (!role) {
    [role] = await db
      .insert(roles)
      .values({ tenantId: tenant.id, code: 'CAMPAIGN_VIEWER', name: 'Campaign Viewer', isSystem: false })
      .returning();
  }
  if (!role) throw new Error('Failed to create role');

  // Rebuilt each run so the fixture always matches GRANTED exactly.
  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, role.id));
  const granted = await db.select().from(permissions).where(inArray(permissions.code, GRANTED));
  if (granted.length !== GRANTED.length) {
    throw new Error(`Expected ${GRANTED.length} permissions, found ${granted.length}. Run db:seed first.`);
  }
  await db.insert(rolePermissions).values(granted.map((p) => ({ roleId: role.id, permissionId: p.id })));

  let user = await db.query.users.findFirst({ where: eq(users.email, EMAIL) });
  if (!user) {
    [user] = await db
      .insert(users)
      .values({
        tenantId: tenant.id,
        email: EMAIL,
        passwordHash: await argon2.hash(PASSWORD),
        firstName: 'Read',
        lastName: 'Only',
        // Critically NOT a tenant admin — that role carries the whole catalog.
        isTenantAdmin: false,
        isActive: true,
      })
      .returning();
  }
  if (!user) throw new Error('Failed to create user');

  const link = await db.query.userRoles.findFirst({
    where: and(eq(userRoles.userId, user.id), eq(userRoles.roleId, role.id)),
  });
  if (!link) await db.insert(userRoles).values({ userId: user.id, roleId: role.id });

  // Any other role would widen the set and defeat the fixture.
  const allLinks = await db.select().from(userRoles).where(eq(userRoles.userId, user.id));
  for (const l of allLinks) {
    if (l.roleId !== role.id) {
      await db.delete(userRoles).where(and(eq(userRoles.userId, user.id), eq(userRoles.roleId, l.roleId)));
    }
  }

  console.log(`RBAC fixture ready: ${EMAIL} / ${PASSWORD} with [${GRANTED.join(', ')}]`);
  await pool.end();
}

main();
