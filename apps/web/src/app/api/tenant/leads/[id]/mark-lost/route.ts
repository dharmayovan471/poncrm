import { markLeadLostSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { markLeadLost } from '@/server/services/lead.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LEAD_MARK_LOST);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = markLeadLostSchema.parse(await req.json());

  const { before, after } = await markLeadLost(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'LEAD_MARK_LOST', entity: 'LEAD', entityId: id, oldValue: { leadStatusId: before.leadStatusId }, newValue: { leadStatusId: after.leadStatusId, lostReasonId: after.lostReasonId, lostReason: after.lostReason } });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
