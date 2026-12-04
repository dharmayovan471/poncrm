import { recordPaymentSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getInvoiceById, recordPayment } from '@/server/services/purchase-invoice.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { runAccountingHook, syncPurchaseInvoice } from '@/server/services/accounts/auto-posting.service';

/** Records a payment; the invoice's status is re-derived from the resulting paid total. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.INVOICE_PAY);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = recordPaymentSchema.parse(await req.json());

  const { before, after } = await recordPayment(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'INVOICE_PAYMENT',
    entity: 'PURCHASE_INVOICE',
    entityId: id,
    oldValue: { paidAmount: before.paidAmount, status: before.status },
    newValue: { paidAmount: after.paidAmount, status: after.status, payment: body },
  });

  // Accounts posting runs after the document is saved and never fails this request.
  await runAccountingHook(tenantId, () => syncPurchaseInvoice(tenantId, id));
  return ok(await getInvoiceById(tenantId, id), 201);
}, { actorTypes: ['TENANT_USER'] });