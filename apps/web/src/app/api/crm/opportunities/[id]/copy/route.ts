import { copyOpportunitySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { copyOpportunityToCustomer, getOpportunityById } from '@/server/services/opportunity.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Copies this enquiry's requirements to another customer. Creates a deal, so
 * it asks for the create right — the source deal is only ever read.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = copyOpportunitySchema.parse(await req.json());

  const { copy, copiedLines } = await copyOpportunityToCustomer(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'OPPORTUNITY_COPY',
    entity: 'OPPORTUNITY',
    entityId: copy.id,
    newValue: { copiedFromOpportunityId: id, customerId: body.customerId, copiedLines, copyAnswers: body.copyAnswers },
  });

  return ok(await getOpportunityById(tenantId, copy.id), 201);
}, { actorTypes: ['TENANT_USER'] });
