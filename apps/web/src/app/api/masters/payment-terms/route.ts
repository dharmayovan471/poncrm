import type { NextRequest } from 'next/server';
import { createPaymentTermSchema, paymentTermListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createPaymentTerm, listPaymentTerms } from '@/server/services/currency.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PAYMENT_TERM_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = paymentTermListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listPaymentTerms(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PAYMENT_TERM_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createPaymentTermSchema.parse(await req.json());

  const term = await createPaymentTerm(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'PAYMENT_TERM_CREATE', entity: 'PAYMENT_TERM', entityId: term.id, newValue: term });

  return ok(term, 201);
}, { actorTypes: ['TENANT_USER'] });
