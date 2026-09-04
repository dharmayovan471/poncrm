import { createCampaignExpenseSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createCampaignExpense, listCampaignExpenses } from '@/server/services/campaign.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CAMPAIGN_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await listCampaignExpenses(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CAMPAIGN_EXPENSE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createCampaignExpenseSchema.parse(await req.json());

  const expense = await createCampaignExpense(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'CAMPAIGN_EXPENSE_CREATE', entity: 'CAMPAIGN_EXPENSE', entityId: expense.id, newValue: expense });

  return ok(expense, 201);
}, { actorTypes: ['TENANT_USER'] });
