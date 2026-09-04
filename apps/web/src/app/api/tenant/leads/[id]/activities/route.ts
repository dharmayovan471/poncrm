import { createLeadActivitySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createLeadActivity, listLeadActivities } from '@/server/services/lead-activity.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const activities = await listLeadActivities(tenantId, id);
  return ok(activities);
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_ACTIVITY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createLeadActivitySchema.parse(await req.json());

  const activity = await createLeadActivity(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'LEAD_ACTIVITY_CREATE', entity: 'LEAD', entityId: id, newValue: activity });

  return ok(activity, 201);
}, { actorTypes: ['TENANT_USER'] });
