import type { NextRequest } from 'next/server';
import { createNegotiationSchema, negotiationListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createNegotiation, listNegotiations } from '@/server/services/negotiation.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.NEGOTIATION_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = negotiationListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listNegotiations(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.NEGOTIATION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createNegotiationSchema.parse(await req.json());

  const negotiation = await createNegotiation(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'NEGOTIATION_CREATE', entity: 'NEGOTIATION', entityId: negotiation.id, newValue: negotiation });

  return ok(negotiation, 201);
}, { actorTypes: ['TENANT_USER'] });
