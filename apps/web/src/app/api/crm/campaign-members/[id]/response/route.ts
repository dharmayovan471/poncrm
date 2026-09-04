import { PERMISSIONS, recordResponseSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { recordMemberResponse } from '@/server/services/campaign.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CAMPAIGN_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = recordResponseSchema.parse(await req.json());

  const { before, after } = await recordMemberResponse(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'CAMPAIGN_RESPONSE_RECORD',
    entity: 'CAMPAIGN',
    entityId: after.campaignId,
    oldValue: { response: before.response },
    newValue: { response: after.response, memberId: id },
  });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
