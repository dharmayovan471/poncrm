import type { NextRequest } from 'next/server';
import { PERMISSIONS, runCarryForwardSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listCarryForwardRuns, runCarryForward } from '@/server/services/leave.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.LEAVE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  return ok({ items: await listCarryForwardRuns(tenantId) });
}, { actorTypes: ['TENANT_USER'] });

/**
 * Closes out a leave year: what's left on each balance either carries into
 * next year's opening balance (capped per leave type) or lapses.
 *
 * Running the same year twice is refused outright, same discipline as
 * `/leave-accrual` — the days it moves may already have been spent or
 * reported on by the time a mistake is noticed.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAVE_POLICY_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = runCarryForwardSchema.parse(await req.json());

  const run = await runCarryForward(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'LEAVE_CARRY_FORWARD_RUN',
    entity: 'LEAVE_CARRY_FORWARD_RUN',
    entityId: run.id,
    newValue: { fromYear: run.fromYear, employeesProcessed: run.employeesProcessed, daysCarried: run.daysCarried, daysLapsed: run.daysLapsed },
  });

  return ok(run, 201);
}, { actorTypes: ['TENANT_USER'] });
