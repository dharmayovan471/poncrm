import { PERMISSIONS, setRolePermissionsSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getRoleById, setRolePermissions } from '@/server/services/role.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Replaces a role's entire permission set — the matrix is edited as a whole. */
export const PUT = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.ROLE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = setRolePermissionsSchema.parse(await req.json());

  const before = await getRoleById(tenantId, id);
  const after = await setRolePermissions(tenantId, id, body);
  await audit({
    action: 'ROLE_PERMISSIONS_SET',
    entity: 'ROLE',
    entityId: id,
    oldValue: { permissionCodes: before.permissionCodes },
    newValue: { permissionCodes: after.permissionCodes },
  });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
