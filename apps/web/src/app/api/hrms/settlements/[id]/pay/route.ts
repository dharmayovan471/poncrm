import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { paySettlement } from '@/server/services/exit.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Marks the settlement paid and closes out everything it touched (§44).
 *
 * The loans it recovered are repaid in full, the claims it paid are marked
 * paid, the exit is settled and the employee moves to an exited status, which
 * is what stops the next payroll run picking them up. There is no way back
 * from here, which is why it is a separate step from approval.
 */
export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.FNF_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const settlement = await paySettlement(tenantId, id, RequestContext.current().userId);
  await audit({
    action: 'FNF_PAID',
    entity: 'FULL_AND_FINAL',
    entityId: id,
    newValue: {
      documentNumber: settlement.documentNumber,
      netPayable: settlement.netPayable,
      employeeId: settlement.employeeId,
      exitedStatusApplied: settlement.exitedStatusApplied,
    },
  });

  return ok(settlement);
}, { actorTypes: ['TENANT_USER'] });
