import type { NextRequest } from 'next/server';
import { createQuotationSchema, quotationListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createQuotation, listQuotations } from '@/server/services/quotation.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.QUOTATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = quotationListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listQuotations(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.QUOTATION_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createQuotationSchema.parse(await req.json());

  const quotation = await createQuotation(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'QUOTATION_CREATE', entity: 'QUOTATION', entityId: quotation.id, newValue: quotation });

  return ok(quotation, 201);
}, { actorTypes: ['TENANT_USER'] });