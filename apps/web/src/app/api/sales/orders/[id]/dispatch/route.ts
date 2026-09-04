import { dispatchSaleOrderSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { dispatchSaleOrder, getSaleOrderById } from '@/server/services/sale-order.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SO_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = dispatchSaleOrderSchema.parse(await req.json());

  const { before, after } = await dispatchSaleOrder(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'SALE_ORDER_DISPATCH', entity: 'SALE_ORDER', entityId: id, oldValue: before, newValue: after });

  return ok(await getSaleOrderById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
