import { disburseLoanSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { disburseLoan } from '@/server/services/loan.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Records that the money has actually been paid out (§40).
 *
 * This is what makes a loan recoverable: only a disbursed loan is deducted from
 * by a payroll run, and only from the period its recovery is set to start.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LOAN_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = disburseLoanSchema.parse(await req.json());

  const loan = await disburseLoan(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'LOAN_DISBURSE',
    entity: 'EMPLOYEE_LOAN',
    entityId: id,
    newValue: {
      documentNumber: loan.documentNumber,
      disbursedDate: loan.disbursedDate,
      principalAmount: loan.principalAmount,
      firstDeduction: `${loan.firstDeductionMonth}/${loan.firstDeductionYear}`,
    },
  });

  return ok(loan);
}, { actorTypes: ['TENANT_USER'] });
