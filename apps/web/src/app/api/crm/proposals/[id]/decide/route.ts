import { decideProposalSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { decideProposal } from '@/server/services/proposal.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PROPOSAL_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideProposalSchema.parse(await req.json());

  const { before, after } = await decideProposal(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PROPOSAL_STATUS_CHANGE', entity: 'PROPOSAL', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
