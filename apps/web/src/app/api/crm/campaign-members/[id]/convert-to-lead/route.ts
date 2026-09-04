import { convertMemberToLeadSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { convertMemberToLead } from '@/server/services/campaign.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * The Marketing to CRM handover. It creates a lead, so it needs the right to
 * create one — a marketer without LEAD_CREATE cannot inject records into the
 * sales pipeline through the side door.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = convertMemberToLeadSchema.parse(await req.json());

  const { lead, campaign } = await convertMemberToLead(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'CAMPAIGN_MEMBER_CONVERT',
    entity: 'LEAD',
    entityId: lead.id,
    newValue: { leadNumber: lead.leadNumber, campaignId: campaign.id, campaignNumber: campaign.campaignNumber },
  });

  return ok(lead, 201);
}, { actorTypes: ['TENANT_USER'] });
