import { convertLeadToOpportunitySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { convertLeadToOpportunity } from '@/server/services/opportunity.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Promotes a lead into the pipeline. Creating the deal is the right that matters. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = convertLeadToOpportunitySchema.parse(await req.json());

  const opportunity = await convertLeadToOpportunity(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'LEAD_CONVERT_TO_OPPORTUNITY',
    entity: 'OPPORTUNITY',
    entityId: opportunity.id,
    newValue: { opportunity, leadId: id },
  });

  return ok(opportunity, 201);
}, { actorTypes: ['TENANT_USER'] });
