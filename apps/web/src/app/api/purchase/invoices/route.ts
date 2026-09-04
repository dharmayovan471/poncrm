import type { NextRequest } from 'next/server';
import { createInvoiceSchema, invoiceListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createInvoice, getInvoiceById, listInvoices } from '@/server/services/purchase-invoice.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.INVOICE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = invoiceListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listInvoices(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.INVOICE_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createInvoiceSchema.parse(await req.json());

  const invoice = await createInvoice(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'INVOICE_CREATE', entity: 'PURCHASE_INVOICE', entityId: invoice.id, newValue: invoice });

  return ok(await getInvoiceById(tenantId, invoice.id), 201);
}, { actorTypes: ['TENANT_USER'] });