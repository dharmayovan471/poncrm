import type { NextRequest } from 'next/server';
import { createSalesInvoiceSchema, salesInvoiceListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createAndIssueSalesInvoice, getInvoiceById, listInvoices } from '@/server/services/sales-invoice.service';
import { audit } from '@/server/services/audit.service';
import { createNotification } from '@/server/services/notification.service';
import { db, saleOrders } from '@/server/db';
import { eq } from 'drizzle-orm';
import { ok } from '@/lib/http';
import { runAccountingHook, syncSalesInvoice } from '@/server/services/accounts/auto-posting.service';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SI_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = salesInvoiceListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listInvoices(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SI_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createSalesInvoiceSchema.parse(await req.json());

  const invoice = await createAndIssueSalesInvoice(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'SALES_INVOICE_CREATE', entity: 'SALES_INVOICE', entityId: invoice.id, newValue: invoice });

  // The sale order's creator is the only individual genuinely tied to that order (no assignedTo/salesperson column) — see notification.service.ts.
  const order = await db.query.saleOrders.findFirst({ where: eq(saleOrders.id, invoice.saleOrderId), columns: { createdBy: true } });
  if (order?.createdBy) {
    await createNotification({
      tenantId,
      userId: order.createdBy,
      type: 'SALES_INVOICE_CREATED',
      title: `Invoice ${invoice.invoiceNumber} issued`,
      message: `Value ${invoice.invoiceTotal} billed against your sale order.`,
      entity: 'SALES_INVOICE',
      entityId: invoice.id,
    });
  }

  // Accounts posting runs after the document is saved and never fails this request.
  await runAccountingHook(tenantId, () => syncSalesInvoice(tenantId, invoice.id));
  return ok(await getInvoiceById(tenantId, invoice.id), 201);
}, { actorTypes: ['TENANT_USER'] });
