import { eq } from 'drizzle-orm';
import { db, platformUsers, tenants, users } from '@/server/db';
import { withAuth } from '@/server/middleware/with-auth';
import { RequestContext } from '@/server/context/request-context';
import { ok, NotFoundError } from '@/lib/http';

export const GET = withAuth(async () => {
  const store = RequestContext.current();

  if (store.actorType === 'SUPER_ADMIN') {
    const admin = await db.query.platformUsers.findFirst({ where: eq(platformUsers.id, store.userId) });
    if (!admin) throw new NotFoundError('Account');
    return ok({
      actorType: 'SUPER_ADMIN' as const,
      id: admin.id,
      email: admin.email,
      fullName: admin.fullName,
      preferences: admin.preferences,
      // A super admin bypasses tenant RBAC server-side, so the client is told
      // to stop asking rather than being handed a list to match against.
      permissions: [] as string[],
      bypassesPermissions: true,
    });
  }

  const user = await db.query.users.findFirst({ where: eq(users.id, store.userId) });
  if (!user) throw new NotFoundError('Account');
  const tenant = store.tenantId ? await db.query.tenants.findFirst({ where: eq(tenants.id, store.tenantId) }) : null;

  return ok({
    actorType: 'TENANT_USER' as const,
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    isTenantAdmin: user.isTenantAdmin,
    tenant: tenant
      ? {
          id: tenant.id,
          companyName: tenant.companyName,
          tenantCode: tenant.tenantCode,
          // Set by the super admin; the tenant app hides any module not listed.
          enabledModules: tenant.enabledModules,
        }
      : null,
    preferences: user.preferences,
    /**
     * Exactly the set the server enforces against — read from the same access
     * token `requirePermission` consults, not re-derived from roles here. Two
     * queries answering "what may this user do?" would eventually disagree, and
     * the UI would then hide a button the API allows, or show one it refuses.
     *
     * This is for rendering only. Every one of these is still checked server-side
     * on the way in; hiding a control is a courtesy, never the control itself.
     */
    permissions: store.permissions,
    bypassesPermissions: false,
  });
});
