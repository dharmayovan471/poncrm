import { completeFollowUpSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { completeFollowUp } from '@/server/services/lead-follow-up.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.FOLLOWUP_COMPLETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = completeFollowUpSchema.parse(await req.json().catch(() => ({})));

  const { before, after } = await completeFollowUp(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'FOLLOWUP_COMPLETE', entity: 'FOLLOWUP', entityId: id, oldValue: { status: before.status }, newValue: { status: after.status, outcome: after.outcome, nextAction: after.nextAction } });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });
