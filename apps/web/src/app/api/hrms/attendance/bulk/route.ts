import type { NextRequest } from 'next/server';
import { bulkMarkAttendanceSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { markAttendanceBulk } from '@/server/services/attendance.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Saves a sheet of edits.
 *
 * Partial success is deliberate: one locked day in a month of two hundred
 * should not throw away the other hundred and ninety-nine. The response says
 * exactly which entries failed and why.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.ATTENDANCE_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = bulkMarkAttendanceSchema.parse(await req.json());

  const result = await markAttendanceBulk(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'ATTENDANCE_MARK_BULK',
    entity: 'ATTENDANCE',
    entityId: null,
    newValue: { requested: body.entries.length, saved: result.saved, failed: result.failed },
  });

  return ok(result);
}, { actorTypes: ['TENANT_USER'] });
