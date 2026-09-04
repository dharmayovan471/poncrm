import { convertQuotationSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { convertQuotationToPurchaseOrder } from '@/server/services/quotation.service';
import { getPurchaseOrderById } from '@/server/services/purchase-order.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Turns the awarded quotation into a draft purchase order. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  // Creating the order needs both the award right and the right to raise a PO.
  requirePermission(PERMISSIONS.QUOTATION_APPROVE);
  requirePermission(PERMISSIONS.PO_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = convertQuotationSchema.parse(await req.json());

  const order = await convertQuotationToPurchaseOrder(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'QUOTATION_CONVERT_TO_PO',
    entity: 'PURCHASE_ORDER',
    entityId: order.id,
    newValue: { quotationId: id, purchaseOrderId: order.id, poNumber: order.poNumber },
  });

  return ok(await getPurchaseOrderById(tenantId, order.id), 201);
}, { actorTypes: ['TENANT_USER'] });