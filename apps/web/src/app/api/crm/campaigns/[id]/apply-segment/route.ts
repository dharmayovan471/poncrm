import { applySegmentSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { applySegmentToCampaign } from '@/server/services/segment.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Materialises a segment into a campaign audience, honouring the opt-outs for
 * whichever channel the campaign runs on.
 *
 * Overriding those opt-outs is deliberately a separate, stronger right than
 * editing a campaign — contacting someone who asked not to be contacted is not
 * an ordinary edit.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.SEGMENT_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = applySegmentSchema.parse(await req.json());

  if (body.includeOptedOut) requirePermission(PERMISSIONS.CONSENT_MANAGE);

  const result = await applySegmentToCampaign(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'CAMPAIGN_APPLY_SEGMENT',
    entity: 'CAMPAIGN',
    entityId: id,
    newValue: { segmentId: body.segmentId, includeOptedOut: body.includeOptedOut, ...result },
  });

  return ok(result, 201);
}, { actorTypes: ['TENANT_USER'] });
