import { reopenOpportunitySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getOpportunityById, reopenOpportunity } from '@/server/services/opportunity.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Re-opens a closed enquiry for the same customer. Gated on the stage-move
 * right rather than plain edit: putting a won or lost deal back into the
 * pipeline changes what the deal reports, exactly like closing it did.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_MOVE_STAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = reopenOpportunitySchema.parse(await req.json());

  const { before, after } = await reopenOpportunity(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'OPPORTUNITY_REOPEN',
    entity: 'OPPORTUNITY',
    entityId: id,
    oldValue: { stageId: before.stageId, wonAt: before.wonAt, lostAt: before.lostAt, closedValue: before.closedValue },
    newValue: { stageId: after.stageId, reopenedAt: after.reopenedAt, reason: body.reason },
  });

  return ok(await getOpportunityById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
