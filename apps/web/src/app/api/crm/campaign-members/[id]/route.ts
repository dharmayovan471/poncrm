import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { removeCampaignMember } from '@/server/services/campaign.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CAMPAIGN_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await removeCampaignMember(tenantId, id);
  await audit({
    action: 'CAMPAIGN_MEMBER_REMOVE',
    entity: 'CAMPAIGN',
    entityId: removed.campaignId,
    oldValue: removed,
  });

  return ok({ message: 'Audience member removed' });
}, { actorTypes: ['TENANT_USER'] });
