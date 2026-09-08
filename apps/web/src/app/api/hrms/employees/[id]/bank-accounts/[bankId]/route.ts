import { updateEmployeeBankAccountSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteEmployeeBankAccount, updateEmployeeBankAccount } from '@/server/services/employee.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string; bankId: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.EMPLOYEE_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id, bankId } = await ctx.params;
  const body = updateEmployeeBankAccountSchema.parse(await req.json());

  const row = await updateEmployeeBankAccount(tenantId, id, bankId, body, RequestContext.current().userId);
  await audit({ action: 'EMPLOYEE_BANK_ACCOUNT_UPDATE', entity: 'EMPLOYEE', entityId: id, newValue: { bankAccountId: row.id } });

  return ok(row);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string; bankId: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.EMPLOYEE_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id, bankId } = await ctx.params;

  await deleteEmployeeBankAccount(tenantId, id, bankId, RequestContext.current().userId);
  await audit({ action: 'EMPLOYEE_BANK_ACCOUNT_DELETE', entity: 'EMPLOYEE', entityId: id, oldValue: { bankAccountId: bankId } });

  return ok({ message: 'Bank account removed.' });
}, { actorTypes: ['TENANT_USER'] });
