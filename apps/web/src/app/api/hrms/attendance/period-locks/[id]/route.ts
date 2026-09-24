import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { unlockPeriod } from '@/server/services/attendance.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Reopens a closed period.
 *
 * The lock row is kept rather than deleted — reopening a period that payroll
 * may already have consumed is precisely the event an audit asks about later.
 */
export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.PAYROLL_LOCK);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const lock = await unlockPeriod(tenantId, id, RequestContext.current().userId);
  await audit({
    action: 'ATTENDANCE_PERIOD_UNLOCK',
    entity: 'ATTENDANCE_PERIOD_LOCK',
    entityId: id,
    newValue: { periodStart: lock.periodStart, periodEnd: lock.periodEnd },
  });

  return ok(lock);
}, { actorTypes: ['TENANT_USER'] });
