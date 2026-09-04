import { addCampaignMembersSchema, campaignMemberListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { addCampaignMembers, listCampaignMembers } from '@/server/services/campaign.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CAMPAIGN_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const { searchParams } = new URL(req.url);
  const query = campaignMemberListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listCampaignMembers(tenantId, id, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CAMPAIGN_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = addCampaignMembersSchema.parse(await req.json());

  const result = await addCampaignMembers(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'CAMPAIGN_MEMBERS_ADD', entity: 'CAMPAIGN', entityId: id, newValue: result });

  return ok(result, 201);
}, { actorTypes: ['TENANT_USER'] });
