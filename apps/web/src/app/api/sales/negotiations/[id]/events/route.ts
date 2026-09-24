import { PERMISSIONS, recordNegotiationEventSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { recordNegotiationEvent } from '@/server/services/negotiation.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Records one step of the back-and-forth — a counter-offer, a customer counter, a plain note. See spec §5/§6. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.NEGOTIATION_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = recordNegotiationEventSchema.parse(await req.json());

  const negotiation = await recordNegotiationEvent(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'NEGOTIATION_EVENT', entity: 'NEGOTIATION', entityId: id, newValue: { eventType: body.eventType, amount: body.amount } });

  return ok(negotiation);
}, { actorTypes: ['TENANT_USER'] });
