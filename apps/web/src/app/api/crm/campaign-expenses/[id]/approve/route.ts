import { decideCampaignExpenseSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { decideCampaignExpense } from '@/server/services/campaign.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Approving spend is deliberately a separate right from recording it, so the
 * person who raises an expense cannot be the only one who signs it off.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CAMPAIGN_EXPENSE_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideCampaignExpenseSchema.parse(await req.json());

  const { before, after } = await decideCampaignExpense(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'CAMPAIGN_EXPENSE_DECIDE',
    entity: 'CAMPAIGN_EXPENSE',
    entityId: id,
    oldValue: { status: before.status },
    newValue: { status: after.status, comments: body.comments },
  });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
