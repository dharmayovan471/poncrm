import { updateInvoiceSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getInvoiceById, updateInvoice } from '@/server/services/purchase-invoice.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Returns the full invoice, including the company and supplier detail the printed copy needs. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.INVOICE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getInvoiceById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.INVOICE_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateInvoiceSchema.parse(await req.json());

  const { before, after } = await updateInvoice(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'INVOICE_UPDATE', entity: 'PURCHASE_INVOICE', entityId: id, oldValue: before, newValue: after });

  return ok(await getInvoiceById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });