import { updateEmployeeSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteEmployee, getEmployeeById, updateEmployee } from '@/server/services/employee.service';
import { requireEmployeeViewOrSelfService } from '@/server/services/hr-scope.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requireEmployeeViewOrSelfService();
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getEmployeeById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.EMPLOYEE_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateEmployeeSchema.parse(await req.json());

  const { before, after } = await updateEmployee(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'EMPLOYEE_UPDATE', entity: 'EMPLOYEE', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.EMPLOYEE_DELETE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteEmployee(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'EMPLOYEE_DELETE', entity: 'EMPLOYEE', entityId: id, oldValue: deleted });

  return ok({ message: `${deleted.displayName ?? deleted.firstName} deleted.` });
}, { actorTypes: ['TENANT_USER'] });
