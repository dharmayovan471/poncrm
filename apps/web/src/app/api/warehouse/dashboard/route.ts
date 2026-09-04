import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getWarehouseDashboard } from '@/server/services/warehouse-dashboard.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req) => {
  requirePermission(PERMISSIONS.REPORT_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const thresholdParam = new URL(req.url).searchParams.get('slowMovingThresholdDays');
  const thresholdDays = thresholdParam ? Number(thresholdParam) : undefined;
  return ok(await getWarehouseDashboard(tenantId, thresholdDays && thresholdDays > 0 ? thresholdDays : undefined));
}, { actorTypes: ['TENANT_USER'] });
