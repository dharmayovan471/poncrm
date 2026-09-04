import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { postCampaignExpense } from '@/server/services/campaign.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Posting is what makes an approved expense count against the campaign budget. */
export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CAMPAIGN_EXPENSE_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { before, after } = await postCampaignExpense(tenantId, id, RequestContext.current().userId);
  await audit({
    action: 'CAMPAIGN_EXPENSE_POST',
    entity: 'CAMPAIGN_EXPENSE',
    entityId: id,
    oldValue: { status: before.status },
    newValue: { status: after.status },
  });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
