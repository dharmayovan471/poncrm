import { convertSalesQuotationSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { convertQuotationToSaleOrder, getSaleOrderById } from '@/server/services/sale-order.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SQ_CONVERT);
  requirePermission(PERMISSIONS.SO_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = convertSalesQuotationSchema.parse(await req.json());

  const order = await convertQuotationToSaleOrder(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'SALES_QUOTATION_CONVERT', entity: 'SALES_QUOTATION', entityId: id, newValue: { saleOrderId: order.id } });

  return ok(await getSaleOrderById(tenantId, order.id), 201);
}, { actorTypes: ['TENANT_USER'] });
