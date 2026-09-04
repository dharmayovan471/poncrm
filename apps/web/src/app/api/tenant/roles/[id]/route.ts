import { PERMISSIONS, updateRoleSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteRole, getRoleById, updateRole } from '@/server/services/role.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.ROLE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getRoleById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.ROLE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateRoleSchema.parse(await req.json());

  const { before, after } = await updateRole(tenantId, id, body);
  await audit({ action: 'ROLE_UPDATE', entity: 'ROLE', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.ROLE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteRole(tenantId, id);
  await audit({ action: 'ROLE_DELETE', entity: 'ROLE', entityId: id, oldValue: removed });

  return ok({ message: `${removed.name} deleted` });
}, { actorTypes: ['TENANT_USER'] });
