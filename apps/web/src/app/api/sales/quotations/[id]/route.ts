import { PERMISSIONS, updateSalesQuotationSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteSalesQuotation, getSalesQuotationById, updateSalesQuotation } from '@/server/services/sales-quotation.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SQ_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getSalesQuotationById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SQ_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateSalesQuotationSchema.parse(await req.json());

  const { before, after } = await updateSalesQuotation(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'SALES_QUOTATION_UPDATE', entity: 'SALES_QUOTATION', entityId: id, oldValue: before, newValue: after });

  return ok(await getSalesQuotationById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.SQ_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteSalesQuotation(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'SALES_QUOTATION_DELETE', entity: 'SALES_QUOTATION', entityId: id, oldValue: deleted });

  return ok({ message: `Quotation ${deleted.quotationNumber} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
