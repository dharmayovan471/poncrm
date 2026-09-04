import { decideRequisitionSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { decideRequisition, getRequisitionById } from '@/server/services/requisition.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  // The authorisation gate — a user without PR_APPROVE is refused before any state changes.
  requirePermission(PERMISSIONS.PR_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideRequisitionSchema.parse(await req.json());

  const { before, after } = await decideRequisition(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: body.decision === 'APPROVED' ? 'PR_APPROVE' : 'PR_REJECT',
    entity: 'REQUISITION',
    entityId: id,
    oldValue: before,
    newValue: after,
  });

  return ok(await getRequisitionById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });