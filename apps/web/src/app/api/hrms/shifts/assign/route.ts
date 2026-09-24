import type { NextRequest } from 'next/server';
import { assignShiftSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { assignShift } from '@/server/services/shift.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/**
 * Moves an employee onto a shift from a date.
 *
 * There is no PATCH: the previous assignment is closed and kept, so the roster
 * for a past month still reports the shift that was actually worked.
 */
export const POST = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.ROSTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const body = assignShiftSchema.parse(await req.json());

  const assignment = await assignShift(tenantId, body, RequestContext.current().userId);
  await audit({
    action: 'SHIFT_ASSIGN',
    entity: 'SHIFT_ASSIGNMENT',
    entityId: assignment.id,
    newValue: { employeeId: assignment.employeeId, shiftId: assignment.shiftId, effectiveFrom: assignment.effectiveFrom },
  });

  return ok(assignment, 201);
}, { actorTypes: ['TENANT_USER'] });
