import type { NextRequest } from 'next/server';
import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getSalesDashboard, type DashboardRange } from '@/server/services/sales-dashboard.service';
import { ok } from '@/lib/http';

/** Everything the Sales Dashboard needs, in one round trip. */
export const GET = withAuth(async (req: NextRequest) => {
  requirePermission(PERMISSIONS.DASHBOARD_VIEW);
  requirePermission(PERMISSIONS.SO_VIEW);
  const tenantId = RequestContext.requireTenantId();

  const { searchParams } = new URL(req.url);
  const range: DashboardRange = {
    dateFrom: searchParams.get('dateFrom') ?? undefined,
    dateTo: searchParams.get('dateTo') ?? undefined,
    warehouseId: searchParams.get('warehouseId') ?? undefined,
    customerId: searchParams.get('customerId') ?? undefined,
    divisionId: searchParams.get('divisionId') ?? undefined,
    salesTeamId: searchParams.get('salesTeamId') ?? undefined,
  };

  return ok(await getSalesDashboard(tenantId, range));
}, { actorTypes: ['TENANT_USER'] });
