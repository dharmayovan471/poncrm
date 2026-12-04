import { PERMISSIONS, type PermissionCode } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { workflowDashboard, type WorkflowModule } from '@/server/services/workflow-dashboard.service';
import { NotFoundError, ok } from '@/lib/http';

/** Each module's flow needs the same right as viewing that module's documents. */
const PERMISSION: Record<WorkflowModule, PermissionCode> = {
  PURCHASE: PERMISSIONS.PO_VIEW,
  SALES: PERMISSIONS.SO_VIEW,
  INVENTORY: PERMISSIONS.STOCK_VIEW,
  HRMS: PERMISSIONS.HR_DASHBOARD_VIEW,
};

/** Steps of the module's flow with what is waiting at each, plus today's to-do list. */
export const GET = withAuth<{ module: string }>(async (_req, ctx) => {
  const { module } = await ctx.params;
  const key = module.toUpperCase() as WorkflowModule;
  if (!(key in PERMISSION)) throw new NotFoundError('Dashboard');
  requirePermission(PERMISSION[key]);
  const tenantId = RequestContext.requireTenantId();
  return ok(await workflowDashboard(tenantId, key));
}, { actorTypes: ['TENANT_USER'] });
