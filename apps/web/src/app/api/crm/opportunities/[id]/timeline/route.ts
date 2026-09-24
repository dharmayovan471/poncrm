import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getOpportunityTimeline } from '@/server/services/lead-timeline.service';
import { ok } from '@/lib/http';

/** The deal's merged trail — audits, activities, notes and follow-ups in one list. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getOpportunityTimeline(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
