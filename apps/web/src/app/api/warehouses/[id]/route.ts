import { updateWarehouseSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteWarehouse, getWarehouseById, updateWarehouse } from '@/server/services/warehouse.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.WAREHOUSE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getWarehouseById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.WAREHOUSE_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateWarehouseSchema.parse(await req.json());

  const { before, after } = await updateWarehouse(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'WAREHOUSE_UPDATE', entity: 'WAREHOUSE', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.WAREHOUSE_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteWarehouse(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'WAREHOUSE_DELETE', entity: 'WAREHOUSE', entityId: id, oldValue: deleted });

  return ok({ message: `Warehouse ${deleted.code} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
