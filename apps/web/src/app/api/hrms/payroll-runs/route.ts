import type { NextRequest } from 'next/server';
import { createPayrollRunSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createRun, listRuns } from '@/server/services/payroll-run.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.PAYROLL_VIEW);
  const tenantId = RequestContext.requireTenantId();
  return ok({ items: await listRuns(tenantId) });
}, { actorTypes: ['TENANT_USER'] });

/**
 * Opens a payroll run for a month (§35).
 *
 * Creating one computes nothing — it only reserves the period. Only one live
 * run can exist per month, because a second would pay everybody twice and
 * nothing downstream could undo that.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PAYROLL_PROCESS);
  const tenantId = RequestContext.requireTenantId();
  const body = createPayrollRunSchema.parse(await req.json());

  const run = await createRun(tenantId, body.year, body.month, RequestContext.current().userId);
  await audit({
    action: 'PAYROLL_RUN_CREATE',
    entity: 'PAYROLL_RUN',
    entityId: run.id,
    newValue: { documentNumber: run.documentNumber, year: run.year, month: run.month },
  });

  return ok(run, 201);
}, { actorTypes: ['TENANT_USER'] });
