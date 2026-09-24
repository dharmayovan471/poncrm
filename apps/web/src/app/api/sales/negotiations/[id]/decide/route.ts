import { decideNegotiationApprovalSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { decideNegotiationApproval } from '@/server/services/negotiation.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** One approver's decision — the discount-approval step spec §7 requires when the requested discount exceeds the configured band. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.NEGOTIATION_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideNegotiationApprovalSchema.parse(await req.json());

  const negotiation = await decideNegotiationApproval(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'NEGOTIATION_APPROVAL_DECIDE', entity: 'NEGOTIATION', entityId: id, newValue: { decision: body.decision } });

  return ok(negotiation);
}, { actorTypes: ['TENANT_USER'] });
