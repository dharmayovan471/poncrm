import { cancelInvoiceSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { cancelInvoice, getInvoiceById } from '@/server/services/purchase-invoice.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { runAccountingHook, syncPurchaseInvoice } from '@/server/services/accounts/auto-posting.service';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.INVOICE_CANCEL);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = cancelInvoiceSchema.parse(await req.json());

  const { before, after } = await cancelInvoice(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'INVOICE_CANCEL', entity: 'PURCHASE_INVOICE', entityId: id, oldValue: before, newValue: after });

  // Accounts posting runs after the document is saved and never fails this request.
  await runAccountingHook(tenantId, () => syncPurchaseInvoice(tenantId, id));
  return ok(await getInvoiceById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });