import type { NextRequest } from 'next/server';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { listApplicableLeaveTypesForEmployee } from '@/server/services/leave.service';
import { ok } from '@/lib/http';

/** GET /api/hrms/leave-policies/applicable-types?employeeId= — which leave types this employee may apply for, for the Apply-for-Leave dialog. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.LEAVE_APPLY);
  const tenantId = RequestContext.requireTenantId();
  const employeeId = new URL(req.url).searchParams.get('employeeId');
  if (!employeeId) return ok({ items: [] });
  return ok({ items: await listApplicableLeaveTypesForEmployee(tenantId, employeeId) });
}, { actorTypes: ['TENANT_USER'] });
