import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getInvoiceById, verifyInvoice } from '@/server/services/purchase-invoice.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { runAccountingHook, syncPurchaseInvoice } from '@/server/services/accounts/auto-posting.service';

/** Verification is the gate to payment — an unverified bill cannot be paid. */
export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.INVOICE_VERIFY);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { before, after } = await verifyInvoice(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'INVOICE_VERIFY', entity: 'PURCHASE_INVOICE', entityId: id, oldValue: before, newValue: after });

  // Accounts posting runs after the document is saved and never fails this request.
  await runAccountingHook(tenantId, () => syncPurchaseInvoice(tenantId, id));
  return ok(await getInvoiceById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });