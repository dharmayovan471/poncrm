import type { NextRequest } from 'next/server';
import { PERMISSIONS, runAccrualSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listAccrualRuns, runAccrual } from '@/server/services/leave.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.LEAVE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  return ok({ items: await listAccrualRuns(tenantId) });
}, { actorTypes: ['TENANT_USER'] });

/**
 * Credits one month of accrual to everyone the policy covers.
 *
 * Running the same month twice is refused outright rather than credited again.
 * A double click would otherwise double everyone's entitlement, and the ledger
 * would record it as two perfectly legitimate credits.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAVE_POLICY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = runAccrualSchema.parse(await req.json());

  const run = await runAccrual(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'LEAVE_ACCRUAL_RUN',
    entity: 'LEAVE_ACCRUAL_RUN',
    entityId: run.id,
    newValue: { year: run.year, month: run.month, employeesCredited: run.employeesCredited, daysCredited: run.daysCredited },
  });

  return ok(run, 201);
}, { actorTypes: ['TENANT_USER'] });
