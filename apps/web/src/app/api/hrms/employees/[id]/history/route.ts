import { withAuth } from '@/server/middleware/with-auth';
import { RequestContext } from '@/server/context/request-context';
import { listEmployeeHistory } from '@/server/services/employee.service';
import { requireEmployeeViewOrSelfService } from '@/server/services/hr-scope.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requireEmployeeViewOrSelfService();
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await listEmployeeHistory(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });
