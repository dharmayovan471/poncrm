import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteProposal, getProposalById } from '@/server/services/proposal.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PROPOSAL_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getProposalById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PROPOSAL_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteProposal(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'PROPOSAL_DELETE', entity: 'PROPOSAL', entityId: id, oldValue: removed });

  return ok({ message: `Proposal ${removed.proposalNumber} deleted` });
}, { actorTypes: ['TENANT_USER'] });
