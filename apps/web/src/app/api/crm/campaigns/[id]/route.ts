import { PERMISSIONS, updateCampaignSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteCampaign, getCampaignById, updateCampaign } from '@/server/services/campaign.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CAMPAIGN_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getCampaignById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CAMPAIGN_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateCampaignSchema.parse(await req.json());

  const { before, after } = await updateCampaign(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'CAMPAIGN_UPDATE', entity: 'CAMPAIGN', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CAMPAIGN_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteCampaign(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'CAMPAIGN_DELETE', entity: 'CAMPAIGN', entityId: id, oldValue: removed });

  return ok({ message: removed.campaignName + ' deleted' });
}, { actorTypes: ['TENANT_USER'] });
