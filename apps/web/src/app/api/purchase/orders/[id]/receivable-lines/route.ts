import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getPurchaseOrderById, getReceivableLines } from '@/server/services/purchase-order.service';
import { ok } from '@/lib/http';

/** Outstanding lines for a PO — the starting point for building a GRN. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.GRN_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  // Resolves through the tenant-scoped getter first so a cross-tenant id 404s.
  const order = await getPurchaseOrderById(tenantId, id);
  const lines = await getReceivableLines(tenantId, id);

  return ok({ purchaseOrder: { id: order.id, poNumber: order.poNumber, supplierId: order.supplierId, warehouseId: order.warehouseId, status: order.status }, lines });
}, { actorTypes: ['TENANT_USER'] });
