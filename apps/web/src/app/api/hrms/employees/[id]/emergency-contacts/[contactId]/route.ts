import { updateEmployeeEmergencyContactSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteEmployeeEmergencyContact, updateEmployeeEmergencyContact } from '@/server/services/employee.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string; contactId: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.EMPLOYEE_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id, contactId } = await ctx.params;
  const body = updateEmployeeEmergencyContactSchema.parse(await req.json());

  const row = await updateEmployeeEmergencyContact(tenantId, id, contactId, body, RequestContext.current().userId);
  await audit({ action: 'EMPLOYEE_EMERGENCY_CONTACT_UPDATE', entity: 'EMPLOYEE', entityId: id, newValue: row });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string; contactId: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.EMPLOYEE_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id, contactId } = await ctx.params;

  await deleteEmployeeEmergencyContact(tenantId, id, contactId, RequestContext.current().userId);
  await audit({ action: 'EMPLOYEE_EMERGENCY_CONTACT_DELETE', entity: 'EMPLOYEE', entityId: id, oldValue: { contactId } });

  return ok({ message: 'Emergency contact removed.' });
}, { actorTypes: ['TENANT_USER'] });
