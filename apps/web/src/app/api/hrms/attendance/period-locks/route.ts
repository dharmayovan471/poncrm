import type { NextRequest } from 'next/server';
import { lockAttendancePeriodSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listPeriodLocks, lockPeriod } from '@/server/services/attendance.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  return ok({ items: await listPeriodLocks(tenantId) });
}, { actorTypes: ['TENANT_USER'] });

/**
 * Closes an attendance period (§29).
 *
 * Gated on PAYROLL_LOCK rather than ATTENDANCE_MANAGE: closing a month is what
 * makes payroll safe to run against it, so it belongs to whoever owns payroll,
 * not to whoever marks the register.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.PAYROLL_LOCK);
  const tenantId = RequestContext.requireTenantId();
  const body = lockAttendancePeriodSchema.parse(await req.json());

  const lock = await lockPeriod(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'ATTENDANCE_PERIOD_LOCK',
    entity: 'ATTENDANCE_PERIOD_LOCK',
    entityId: lock.id,
    newValue: { periodStart: lock.periodStart, periodEnd: lock.periodEnd, daysLocked: lock.daysLocked },
  });

  return ok(lock, 201);
}, { actorTypes: ['TENANT_USER'] });
