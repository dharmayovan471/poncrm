import { PERMISSIONS, recordRepaymentSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { recordRepayment } from '@/server/services/loan.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Records a repayment made outside payroll — a lump sum, a settlement on exit,
 * or a write-off (§40).
 *
 * The balance is rebuilt from the repayment rows rather than nudged, so this
 * and the payroll deductions cannot disagree about what is still owed.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LOAN_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = recordRepaymentSchema.parse(await req.json());

  const result = await recordRepayment(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'LOAN_REPAYMENT',
    entity: 'EMPLOYEE_LOAN',
    entityId: id,
    newValue: { ...body, outstandingAfter: result.outstandingPrincipal, closed: result.closed },
  });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
