import type { NextRequest } from 'next/server';
import { createRfqSchema, rfqListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createRfq, listRfqs } from '@/server/services/rfq.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.RFQ_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = rfqListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listRfqs(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.RFQ_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createRfqSchema.parse(await req.json());

  const rfq = await createRfq(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'RFQ_CREATE', entity: 'RFQ', entityId: rfq.id, newValue: rfq });

  return ok(rfq, 201);
}, { actorTypes: ['TENANT_USER'] });