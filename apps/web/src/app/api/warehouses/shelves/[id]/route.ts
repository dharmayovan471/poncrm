import { PERMISSIONS, updateShelfSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteShelf, getShelfById, updateShelf } from '@/server/services/warehouse-location.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LOCATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getShelfById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LOCATION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateShelfSchema.parse(await req.json());

  const { before, after } = await updateShelf(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'SHELF_UPDATE', entity: 'SHELF', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LOCATION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteShelf(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'SHELF_DELETE', entity: 'SHELF', entityId: id, oldValue: removed });

  return ok({ message: `Shelf ${removed.code} deleted` });
}, { actorTypes: ['TENANT_USER'] });
