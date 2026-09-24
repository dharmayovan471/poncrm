import { decideLoanSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { decideLoan } from '@/server/services/loan.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Approves or rejects a loan (§40).
 *
 * Approving commits to lending the money; it does not start recovering it.
 * That needs disbursement, because taking instalments for money nobody has
 * handed over would be its own kind of wrong.
 *
 * Gated on LOAN_APPROVE rather than LOAN_MANAGE, so whoever raises a loan
 * cannot also sign it off.
 */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.LOAN_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideLoanSchema.parse(await req.json());

  const loan = await decideLoan(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: `LOAN_${body.decision}`,
    entity: 'EMPLOYEE_LOAN',
    entityId: id,
    newValue: {
      documentNumber: loan.documentNumber,
      decision: body.decision,
      principalAmount: loan.principalAmount,
      emiAmount: loan.emiAmount,
      remarks: body.decisionRemarks,
    },
  });

  return ok(loan);
}, { actorTypes: ['TENANT_USER'] });
