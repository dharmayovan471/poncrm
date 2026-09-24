import { decideAttendanceCorrectionSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { decideCorrection } from '@/server/services/attendance.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** Approves or rejects a correction. Approving rewrites the day. */
export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.ATTENDANCE_APPROVE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = decideAttendanceCorrectionSchema.parse(await req.json());

  const row = await decideCorrection(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: `ATTENDANCE_CORRECTION_${body.decision}`,
    entity: 'ATTENDANCE_CORRECTION',
    entityId: id,
    newValue: { attendanceDate: row.attendanceDate, decision: body.decision, remarks: body.decisionRemarks },
  });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });
