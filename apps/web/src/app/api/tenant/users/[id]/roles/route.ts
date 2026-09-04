import { PERMISSIONS, setUserRolesSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getUserById, setUserRoles } from '@/server/services/user-admin.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Replaces a user's entire role set. Guarded against removing the tenant's
 * last administrator and against a user demoting their own account.
 */
export const PUT = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.USER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = setUserRolesSchema.parse(await req.json());
  const actor = RequestContext.current().userId;

  const before = await getUserById(tenantId, id);
  const after = await setUserRoles(tenantId, id, body, actor);
  await audit({
    action: 'USER_ROLES_SET',
    entity: 'USER',
    entityId: id,
    oldValue: { roles: before.roles.map((r) => r.code) },
    newValue: { roles: after.roles.map((r) => r.code) },
  });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
