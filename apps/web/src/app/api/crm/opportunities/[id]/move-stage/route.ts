import { moveOpportunityStageSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getOpportunityById, moveOpportunityStage } from '@/server/services/opportunity.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Moving a deal through the pipeline is its own right — a salesperson may edit
 * a deal's details without being able to declare it won.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_MOVE_STAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = moveOpportunityStageSchema.parse(await req.json());

  const { before, after, daysInPreviousStage, settledLeadId } = await moveOpportunityStage(
    tenantId,
    id,
    body,
    RequestContext.current().userId,
  );
  await audit({
    action: 'OPPORTUNITY_MOVE_STAGE',
    entity: 'OPPORTUNITY',
    entityId: id,
    oldValue: { stageId: before.stageId },
    newValue: {
      stageId: after.stageId,
      daysInPreviousStage,
      comments: body.comments,
      // Closing a deal also settles the lead behind it, which is a second
      // entity changing — the trail has to say so.
      settledLeadId,
      closedValue: after.closedValue,
    },
  });

  return ok(await getOpportunityById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
