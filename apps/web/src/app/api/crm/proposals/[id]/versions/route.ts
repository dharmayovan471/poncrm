import { createProposalVersionSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createProposalVersion } from '@/server/services/proposal.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Cuts a new version — never overwrites the one it replaces (spec §12). */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.PROPOSAL_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createProposalVersionSchema.parse(await req.json());

  const version = await createProposalVersion(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'PROPOSAL_VERSION_CREATE', entity: 'PROPOSAL', entityId: id, newValue: version });

  return ok(version, 201);
}, { actorTypes: ['TENANT_USER'] });
