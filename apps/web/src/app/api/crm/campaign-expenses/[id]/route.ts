import { PERMISSIONS, updateCampaignExpenseSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { updateCampaignExpense } from '@/server/services/campaign.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CAMPAIGN_EXPENSE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateCampaignExpenseSchema.parse(await req.json());

  const { before, after } = await updateCampaignExpense(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'CAMPAIGN_EXPENSE_UPDATE',
    entity: 'CAMPAIGN_EXPENSE',
    entityId: id,
    oldValue: before,
    newValue: after,
  });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
