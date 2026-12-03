import { recordSalesPaymentSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getInvoiceById, recordPayment } from '@/server/services/sales-invoice.service';
import { audit } from '@/server/services/audit.service';
import { createNotification } from '@/server/services/notification.service';
import { ok } from '@/lib/http';
import { runAccountingHook, syncSalesInvoice } from '@/server/services/accounts/auto-posting.service';

/** Records a payment; the invoice's status is re-derived from the resulting paid total. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SI_PAY);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = recordSalesPaymentSchema.parse(await req.json());

  const { before, after } = await recordPayment(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'SALES_INVOICE_PAYMENT',
    entity: 'SALES_INVOICE',
    entityId: id,
    oldValue: { paidAmount: before.paidAmount, status: before.status },
    newValue: { paidAmount: after.paidAmount, status: after.status, payment: body },
  });

  if (before.createdBy) {
    await createNotification({
      tenantId,
      userId: before.createdBy,
      type: 'SALES_INVOICE_PAYMENT_RECEIVED',
      title: `Payment received: ${before.invoiceNumber}`,
      message: `${body.amount} recorded — status is now ${after.status}.`,
      entity: 'SALES_INVOICE',
      entityId: id,
    });
  }

  // Accounts posting runs after the document is saved and never fails this request.
  await runAccountingHook(tenantId, () => syncSalesInvoice(tenantId, id));
  return ok(await getInvoiceById(tenantId, id), 201);
}, { actorTypes: ['TENANT_USER'] });
