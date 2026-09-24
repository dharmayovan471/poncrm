import type { NextRequest } from 'next/server';
import { createAttendanceCorrectionSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createCorrection, listCorrections } from '@/server/services/attendance.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const status = new URL(req.url).searchParams.get('status') ?? undefined;
  return ok({ items: await listCorrections(tenantId, status) });
}, { actorTypes: ['TENANT_USER'] });

/**
 * Asks for a day that is already marked — or already locked — to be changed.
 *
 * The request never applies itself; approving it does (§27), and the approval
 * re-grades the day rather than trusting the requested status.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.ATTENDANCE_CORRECT);
  const tenantId = RequestContext.requireTenantId();
  const body = createAttendanceCorrectionSchema.parse(await req.json());

  const row = await createCorrection(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'ATTENDANCE_CORRECTION_CREATE',
    entity: 'ATTENDANCE_CORRECTION',
    entityId: row.id,
    newValue: {
      attendanceDate: row.attendanceDate,
      previousStatus: row.previousStatus,
      requestedStatus: row.requestedStatus,
      reason: row.reason,
    },
  });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
