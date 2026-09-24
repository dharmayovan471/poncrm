import type { NextRequest } from 'next/server';
import { attendanceSheetQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getAttendanceSheet } from '@/server/services/attendance.service';
import { ok } from '@/lib/http';

/** The month grid, with the per-employee totals payroll will consume (§26). */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = attendanceSheetQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await getAttendanceSheet(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });
