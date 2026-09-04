import { decideSalesQuotationSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { decideSalesQuotation, getSalesQuotationById } from '@/server/services/sales-quotation.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SQ_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideSalesQuotationSchema.parse(await req.json());

  if (body.status === 'SENT') requirePermission(PERMISSIONS.SQ_SEND);

  const { before, after } = await decideSalesQuotation(tenantId, id, body.status, RequestContext.current().userId);
  await audit({ action: `SALES_QUOTATION_${body.status}`, entity: 'SALES_QUOTATION', entityId: id, oldValue: before, newValue: after });

  return ok(await getSalesQuotationById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
