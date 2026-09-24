import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getSaleOrderById } from '@/server/services/sale-order.service';
import { getDeliverableLines } from '@/server/services/delivery.service';
import { ok } from '@/lib/http';

/** Outstanding lines for a sale order — the starting point for building a Delivery. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.DELIVERY_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  // Resolves through the tenant-scoped getter first so a cross-tenant id 404s.
  const order = await getSaleOrderById(tenantId, id);
  const lines = await getDeliverableLines(tenantId, id);

  return ok({ saleOrder: { id: order.id, orderNumber: order.orderNumber, customerId: order.customerId, warehouseId: order.warehouseId, status: order.status }, lines });
}, { actorTypes: ['TENANT_USER'] });
