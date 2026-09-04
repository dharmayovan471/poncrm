import { updateQuotationSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteQuotation, getQuotationById, updateQuotation } from '@/server/services/quotation.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.QUOTATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getQuotationById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.QUOTATION_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateQuotationSchema.parse(await req.json());

  const { before, after } = await updateQuotation(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'QUOTATION_UPDATE', entity: 'QUOTATION', entityId: id, oldValue: before, newValue: after });

  return ok(await getQuotationById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.QUOTATION_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteQuotation(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'QUOTATION_DELETE', entity: 'QUOTATION', entityId: id, oldValue: deleted });

  return ok({ message: `Quotation ${deleted.quotationNumber} deleted.` });
}, { actorTypes: ['TENANT_USER'] });