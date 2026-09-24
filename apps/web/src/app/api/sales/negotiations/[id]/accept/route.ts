import { acceptNegotiationSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { acceptNegotiation } from '@/server/services/negotiation.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Customer accepts the negotiated terms — produces the final quotation
 * revision and closes the loop (spec §8). Requires both NEGOTIATION_MANAGE
 * (running the deal) and QUOTATION_REVISION_CREATE (the revision this cuts)
 * since accepting genuinely performs both acts.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.NEGOTIATION_MANAGE);
  requirePermission(PERMISSIONS.QUOTATION_REVISION_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = acceptNegotiationSchema.parse(await req.json());

  const result = await acceptNegotiation(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'NEGOTIATION_ACCEPT', entity: 'NEGOTIATION', entityId: id, newValue: { finalPrice: body.finalPrice, revisionId: result.revision.id } });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
