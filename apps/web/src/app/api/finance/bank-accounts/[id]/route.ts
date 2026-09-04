import { updateBankAccountSchema, PERMISSIONS } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteBankAccount, getBankAccountById, updateBankAccount } from '@/server/services/setup-master.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const GET = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.FINANCE_MASTER_VIEW);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  return ok(await getBankAccountById(tenantId, id));
}, { actorTypes: ['TENANT_USER'] });

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.FINANCE_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateBankAccountSchema.parse(await req.json());

  const { before, after } = await updateBankAccount(tenantId, id, body, RequestContext.current().userId);
  await audit({ action: 'BANK_ACCOUNT_UPDATE', entity: 'BANK_ACCOUNT', entityId: id, oldValue: before, newValue: after });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.FINANCE_MASTER_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const deleted = await deleteBankAccount(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'BANK_ACCOUNT_DELETE', entity: 'BANK_ACCOUNT', entityId: id, oldValue: deleted });

  return ok({ message: `Bank account deleted.` });
}, { actorTypes: ['TENANT_USER'] });
