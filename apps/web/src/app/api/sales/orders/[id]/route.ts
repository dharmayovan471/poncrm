import { PERMISSIONS, updateSaleOrderSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteSaleOrder, getSaleOrderById, updateSaleOrder } from '@/server/services/sale-order.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SO_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getSaleOrderById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SO_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateSaleOrderSchema.parse(await req.json());

  const { before, after } = await updateSaleOrder(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'SALE_ORDER_UPDATE', entity: 'SALE_ORDER', entityId: id, oldValue: before, newValue: after });

  return ok(await getSaleOrderById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SO_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteSaleOrder(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'SALE_ORDER_DELETE', entity: 'SALE_ORDER', entityId: id, oldValue: deleted });

  return ok({ message: `Sale order ${deleted.orderNumber} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
