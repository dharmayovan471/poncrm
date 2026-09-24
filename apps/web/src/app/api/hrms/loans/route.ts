import type { NextRequest } from 'next/server';
import { createLoanSchema, loanListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createLoan, listLoans } from '@/server/services/loan.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOAN_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  return ok(await listLoans(tenantId, loanListQuerySchema.parse(Object.fromEntries(searchParams))));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Raises a loan or advance (§40).
 *
 * The schedule is worked out and stored now, so the instalment and the total
 * cost are visible before anyone commits to it. Nothing is recovered until the
 * loan is approved *and* disbursed.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LOAN_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = createLoanSchema.parse(await req.json());

  const loan = await createLoan(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'LOAN_CREATE',
    entity: 'EMPLOYEE_LOAN',
    entityId: loan.id,
    newValue: {
      documentNumber: loan.documentNumber,
      employeeId: loan.employeeId,
      principalAmount: loan.principalAmount,
      tenureMonths: loan.tenureMonths,
      emiAmount: loan.emiAmount,
      totalInterest: loan.totalInterest,
    },
  });

  return ok(loan, 201);
}, { actorTypes: ['TENANT_USER'] });
