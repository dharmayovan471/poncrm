import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { cancelSelfLeave } from '@/server/services/self-service.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Withdrawing one's own request, which releases the days it reserved.
 *
 * Somebody else's request reads as missing — the ownership check happens before
 * anything is cancelled, so a guessed id cannot withdraw a colleague's leave.
 */
export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const request = await cancelSelfLeave(tenantId, id, RequestContext.current().userId);
  await audit({
    action: 'SELF_LEAVE_CANCEL',
    entity: 'LEAVE_REQUEST',
    entityId: id,
    newValue: { documentNumber: request.documentNumber },
  });

  return ok(request);
}, { actorTypes: ['TENANT_USER'] });
