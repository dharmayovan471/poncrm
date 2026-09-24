import type { NextRequest } from 'next/server';
import { createProposalSchema, PERMISSIONS, proposalListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createProposal, listProposals } from '@/server/services/proposal.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PROPOSAL_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = proposalListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listProposals(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PROPOSAL_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createProposalSchema.parse(await req.json());

  const proposal = await createProposal(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'PROPOSAL_CREATE', entity: 'PROPOSAL', entityId: proposal.id, newValue: proposal });

  return ok(proposal, 201);
}, { actorTypes: ['TENANT_USER'] });
