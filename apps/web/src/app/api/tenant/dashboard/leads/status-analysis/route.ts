import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { getLeadStatusAnalysis } from '@/server/services/lead-dashboard.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async () => {
  requirePermission(PERMISSIONS.DASHBOARD_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const analysis = await getLeadStatusAnalysis(tenantId);
  return ok(analysis);
}, { actorTypes: ['TENANT_USER'] });
