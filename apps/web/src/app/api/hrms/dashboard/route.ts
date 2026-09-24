import type { NextRequest } from 'next/server';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getHrDashboard, type HrDashboardRange } from '@/server/services/hr-dashboard.service';
import { ok } from '@/lib/http';

/** Everything the HR Dashboard needs, in one round trip (spec §38). */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.HR_DASHBOARD_VIEW);
  const tenantId = RequestContext.requireTenantId();

  const { searchParams } = new URL(req.url);
  const range: HrDashboardRange = {
    dateFrom: searchParams.get('dateFrom') ?? undefined,
    dateTo: searchParams.get('dateTo') ?? undefined,
    departmentId: searchParams.get('departmentId') ?? undefined,
    branchId: searchParams.get('branchId') ?? undefined,
    designationId: searchParams.get('designationId') ?? undefined,
    employeeTypeId: searchParams.get('employeeTypeId') ?? undefined,
  };

  return ok(await getHrDashboard(tenantId, range));
}, { actorTypes: ['TENANT_USER'] });
