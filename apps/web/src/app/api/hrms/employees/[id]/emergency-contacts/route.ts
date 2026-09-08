import { createEmployeeEmergencyContactSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createEmployeeEmergencyContact, listEmployeeEmergencyContacts } from '@/server/services/employee.service';
import { requireEmployeeViewOrSelfService } from '@/server/services/hr-scope.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requireEmployeeViewOrSelfService();
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await listEmployeeEmergencyContacts(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.EMPLOYEE_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createEmployeeEmergencyContactSchema.parse(await req.json());

  const row = await createEmployeeEmergencyContact(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'EMPLOYEE_EMERGENCY_CONTACT_CREATE', entity: 'EMPLOYEE', entityId: id, newValue: row });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
