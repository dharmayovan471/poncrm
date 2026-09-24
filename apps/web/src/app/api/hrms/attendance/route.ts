import type { NextRequest } from 'next/server';
import { attendanceListQuerySchema, markAttendanceSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listAttendance, markAttendance } from '@/server/services/attendance.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = attendanceListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listAttendance(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

/**
 * Marks one day. Creates the row when the roster has not been generated, so
 * attendance can be recorded without generating a period first.
 *
 * The status that comes back may differ from the one sent: a day is graded
 * against its shift, and ninety minutes on the clock is not a full day however
 * it was entered.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.ATTENDANCE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = markAttendanceSchema.parse(await req.json());

  const row = await markAttendance(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'ATTENDANCE_MARK',
    entity: 'ATTENDANCE',
    entityId: row.id,
    newValue: {
      employeeId: row.employeeId,
      attendanceDate: row.attendanceDate,
      requestedStatus: body.status,
      status: row.status,
      payableDays: row.payableDays,
    },
  });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });
