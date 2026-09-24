import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { withdrawSelfClaim } from '@/server/services/self-service.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Withdrawing one's own claim. Somebody else's reads as missing. */
export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.HR_SELF_SERVICE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const claim = await withdrawSelfClaim(tenantId, id, RequestContext.current().userId);
  await audit({
    action: 'SELF_CLAIM_WITHDRAW',
    entity: 'REIMBURSEMENT',
    entityId: id,
    newValue: { documentNumber: claim.documentNumber },
  });

  return ok(claim);
}, { actorTypes: ['TENANT_USER'] });
