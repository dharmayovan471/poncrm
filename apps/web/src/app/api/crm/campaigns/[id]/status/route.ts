import { changeCampaignStatusSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { changeCampaignStatus, getCampaignById } from '@/server/services/campaign.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Launching a campaign is its own right — someone may draft and cost a campaign
 * without being able to put it in front of customers.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CAMPAIGN_LAUNCH);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = changeCampaignStatusSchema.parse(await req.json());

  const { before, after } = await changeCampaignStatus(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'CAMPAIGN_STATUS_CHANGE',
    entity: 'CAMPAIGN',
    entityId: id,
    oldValue: { status: before.status },
    newValue: { status: after.status, comments: body.comments },
  });

  return ok(await getCampaignById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
