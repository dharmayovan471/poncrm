import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getLeadTimeline } from '@/server/services/lead-timeline.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const timeline = await getLeadTimeline(tenantId, id);
  return ok(timeline);
}, { actorTypes: ['TENANT_USER'] });
