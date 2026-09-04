import type { NextRequest } from 'next/server';
import { campaignListQuerySchema, createCampaignSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createCampaign, listCampaigns } from '@/server/services/campaign.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CAMPAIGN_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = campaignListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listCampaigns(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.CAMPAIGN_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createCampaignSchema.parse(await req.json());

  const campaign = await createCampaign(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'CAMPAIGN_CREATE', entity: 'CAMPAIGN', entityId: campaign.id, newValue: campaign });

  return ok(campaign, 201);
}, { actorTypes: ['TENANT_USER'] });
