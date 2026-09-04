import { PERMISSIONS, updateTenantUserSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteUser, getUserById, updateUser } from '@/server/services/user-admin.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.USER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getUserById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.USER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateTenantUserSchema.parse(await req.json());
  const actor = RequestContext.current().userId;

  const { before, after } = await updateUser(tenantId, id, body, actor, actor);
  await audit({ action: 'USER_UPDATE', entity: 'USER', entityId: id, oldValue: { isActive: before.isActive }, newValue: { isActive: after.isActive } });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.USER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const actor = RequestContext.current().userId;

  const removed = await deleteUser(tenantId, id, actor);
  await audit({ action: 'USER_DELETE', entity: 'USER', entityId: id, oldValue: { email: removed.email } });

  return ok({ message: `${removed.firstName} ${removed.lastName} removed` });
}, { actorTypes: ['TENANT_USER'] });
