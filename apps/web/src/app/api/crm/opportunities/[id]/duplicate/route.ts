import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { duplicateOpportunity, getOpportunityById } from '@/server/services/opportunity.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Duplicates this opportunity in place, for the same customer — a distinct
 * action from "Copy to Customer" (which re-targets a different account and
 * gets a fresh running number). This keeps the original's number and its
 * whole lettered family together: SC/26-27/00002, /00002 A, /00002 B, ...
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { copy, copiedLines } = await duplicateOpportunity(tenantId, id, RequestContext.current().userId);
  await audit({
    action: 'OPPORTUNITY_COPY',
    entity: 'OPPORTUNITY',
    entityId: copy.id,
    newValue: { copiedFromOpportunityId: id, opportunityNumber: copy.opportunityNumber, copiedLines },
  });

  return ok(await getOpportunityById(tenantId, copy.id), 201);
}, { actorTypes: ['TENANT_USER'] });
