import { cancelFollowUpSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { cancelFollowUp } from '@/server/services/lead-follow-up.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.FOLLOWUP_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = cancelFollowUpSchema.parse(await req.json());

  const { before, after } = await cancelFollowUp(tenantId, id, body.cancelledReason, RequestContext.current().userId);
  await audit({ action: 'FOLLOWUP_CANCEL', entity: 'FOLLOWUP', entityId: id, oldValue: { status: before.status }, newValue: { status: after.status, cancelledReason: after.cancelledReason } });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
