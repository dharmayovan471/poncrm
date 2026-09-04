import type { NextRequest } from 'next/server';
import { createOpportunitySchema, opportunityListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createOpportunity, listOpportunities } from '@/server/services/opportunity.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = opportunityListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listOpportunities(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createOpportunitySchema.parse(await req.json());

  const opportunity = await createOpportunity(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'OPPORTUNITY_CREATE', entity: 'OPPORTUNITY', entityId: opportunity.id, newValue: opportunity });

  return ok(opportunity, 201);
}, { actorTypes: ['TENANT_USER'] });
