import { createEmployeeSchema, employeeListQuerySchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createEmployee, listEmployees } from '@/server/services/employee.service';
import { requireEmployeeViewOrSelfService } from '@/server/services/hr-scope.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth(async (req) => {
  requireEmployeeViewOrSelfService();
  const tenantId = RequestContext.requireTenantId();
  const { searchParams } = new URL(req.url);
  const query = employeeListQuerySchema.parse(Object.fromEntries(searchParams));
  return ok(await listEmployees(tenantId, query));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req) => {
  requirePermission(PERMISSIONS.EMPLOYEE_CREATE);
  const tenantId = RequestContext.requireTenantId();
  const body = createEmployeeSchema.parse(await req.json());

  const row = await createEmployee(tenantId, body, RequestContext.current().userId);
  await audit({ action: 'EMPLOYEE_CREATE', entity: 'EMPLOYEE', entityId: row.id, newValue: row });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
