import { PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { activateEmployee, getOnboardingProgress } from '@/server/services/employee-onboarding.service';
import { requireEmployeeViewOrSelfService } from '@/server/services/hr-scope.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requireEmployeeViewOrSelfService();
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getOnboardingProgress(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.EMPLOYEE_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const row = await activateEmployee(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'EMPLOYEE_ACTIVATE', entity: 'EMPLOYEE', entityId: id, newValue: row });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });
