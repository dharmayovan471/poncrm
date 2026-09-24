import type { NextRequest } from 'next/server';
import { createReimbursementSchema, PERMISSIONS, reimbursementListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createReimbursement, listReimbursements } from '@/server/services/loan.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.REIMBURSEMENT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  return ok(await listReimbursements(tenantId, reimbursementListQuerySchema.parse(Object.fromEntries(searchParams))));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Raises an expense claim (§41).
 *
 * Nothing is paid until it is approved, and then it is paid by the next payroll
 * run that covers the expense date — as an earning that is never pro-rated for
 * loss of pay and never counts toward PF or ESI wages, because money handed
 * back against a receipt is not salary.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.REIMBURSEMENT_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createReimbursementSchema.parse(await req.json());

  const claim = await createReimbursement(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'REIMBURSEMENT_CREATE',
    entity: 'REIMBURSEMENT',
    entityId: claim.id,
    newValue: {
      documentNumber: claim.documentNumber,
      employeeId: claim.employeeId,
      category: claim.category,
      claimedAmount: claim.claimedAmount,
    },
  });

  return ok(claim, 201);
}, { actorTypes: ['TENANT_USER'] });
