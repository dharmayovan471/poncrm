import { createLeadActivitySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createOpportunityActivity, listOpportunityActivities } from '@/server/services/lead-activity.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** A deal's own activity trail — what the Timeline tab reads. */
export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await listOpportunityActivities(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.OPPORTUNITY_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createLeadActivitySchema.parse(await req.json());

  const activity = await createOpportunityActivity(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'OPPORTUNITY_ACTIVITY_CREATE', entity: 'OPPORTUNITY', entityId: id, newValue: activity });

  return ok(activity, 201);
}, { actorTypes: ['TENANT_USER'] });
