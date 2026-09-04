import { PERMISSIONS, updateBankDetailSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { requirePermission } from '@/server/middleware/require-permission';
import { RequestContext } from '@/server/context/request-context';
import { deleteBankDetail, maskAccountNumber, updateBankDetail } from '@/server/services/customer.service';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';

export const PATCH = withAuth<{ id: string }>(async (req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_BANK_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;
  const body = updateBankDetailSchema.parse(await req.json());

  const { before, after } = await updateBankDetail(tenantId, id, body, RequestContext.current().userId);
  await audit({
    action: 'CUSTOMER_BANK_UPDATE',
    entity: 'CUSTOMER_BANK',
    entityId: id,
    oldValue: { ...before, accountNumber: maskAccountNumber(before.accountNumber) },
    newValue: { ...after, accountNumber: maskAccountNumber(after.accountNumber) },
  });

  return ok(after);
}, { actorTypes: ['TENANT_USER'] });

export const DELETE = withAuth<{ id: string }>(async (_req, ctx) => {
  requirePermission(PERMISSIONS.CUSTOMER_BANK_MANAGE);
  const tenantId = RequestContext.requireTenantId();
  const { id } = await ctx.params;

  const removed = await deleteBankDetail(tenantId, id, RequestContext.current().userId);
  await audit({ action: 'CUSTOMER_BANK_DELETE', entity: 'CUSTOMER_BANK', entityId: id, oldValue: { ...removed, accountNumber: maskAccountNumber(removed.accountNumber) } });

  return ok({ message: `${removed.bankName} account removed` });
}, { actorTypes: ['TENANT_USER'] });
