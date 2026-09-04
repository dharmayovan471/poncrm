import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getRfqById, sendRfq } from '@/server/services/rfq.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Issues the RFQ to its suppliers. Records the issue so responses can be
 * tracked — it does not send email; that arrives with the notifications phase.
 */
export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.RFQ_SEND);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const { before, after } = await sendRfq(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'RFQ_SEND', entity: 'RFQ', entityId: id, oldValue: before, newValue: after });

  return ok(await getRfqById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });