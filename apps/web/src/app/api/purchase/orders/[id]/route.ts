import { updatePurchaseOrderSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deletePurchaseOrder, getPurchaseOrderById, updatePurchaseOrder } from '@/server/services/purchase-order.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PO_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getPurchaseOrderById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PO_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updatePurchaseOrderSchema.parse(await req.json());

  const { before, after } = await updatePurchaseOrder(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PO_UPDATE', entity: 'PURCHASE_ORDER', entityId: id, oldValue: before, newValue: after });

  return ok(await getPurchaseOrderById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PO_CANCEL);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deletePurchaseOrder(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'PO_DELETE', entity: 'PURCHASE_ORDER', entityId: id, oldValue: deleted });

  return ok({ message: `Purchase order ${deleted.poNumber} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
