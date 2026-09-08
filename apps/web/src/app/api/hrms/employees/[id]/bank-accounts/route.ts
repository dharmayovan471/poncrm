import { createEmployeeBankAccountSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { hasPermission, requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { createEmployeeBankAccount, listEmployeeBankAccounts } from '@/server/services/employee.service';
import { requireEmployeeViewOrSelfService } from '@/server/services/hr-scope.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

/** `?reveal=true` returns the unmasked account number — permission-gated and separately audited, per §11. */
export const GET = withAuth<{ id: string }>(async (req, ctx) => {
  requireEmployeeViewOrSelfService();
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const { searchParams } = new URL(req.url);
  const wantsReveal = searchParams.get('reveal') === 'true';
  const reveal = wantsReveal && hasPermission(PERMISSIONS.EMPLOYEE_BANK_REVEAL);

  const rows = await listEmployeeBankAccounts(tenantId, id, reveal);
  if (reveal) await audit({ action: 'EMPLOYEE_BANK_REVEAL', entity: 'EMPLOYEE', entityId: id });

  return ok(rows);
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.EMPLOYEE_EDIT);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = createEmployeeBankAccountSchema.parse(await req.json());

  const row = await createEmployeeBankAccount(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'EMPLOYEE_BANK_ACCOUNT_CREATE', entity: 'EMPLOYEE', entityId: id, newValue: { bankAccountId: row.id } });

  return ok(row, 201);
}, { actorTypes: ['TENANT_USER'] });
