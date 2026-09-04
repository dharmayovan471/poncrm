import type { NextRequest } from 'next/server';
import { createSalesQuotationSchema, PERMISSIONS, salesQuotationListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createSalesQuotation, listSalesQuotations } from '@/server/services/sales-quotation.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SQ_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = salesQuotationListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listSalesQuotations(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.SQ_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createSalesQuotationSchema.parse(await req.json());

  const quotation = await createSalesQuotation(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'SALES_QUOTATION_CREATE', entity: 'SALES_QUOTATION', entityId: quotation.id, newValue: quotation });

  return ok(quotation, 201);
}, { actorTypes: ['TENANT_USER'] });
