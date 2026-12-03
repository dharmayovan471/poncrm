import { PERMISSIONS, accCancelSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { cancelExpense } from '@/server/services/accounts/expense.service';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  const { tenantId } = await scope(PERMISSIONS.VOUCHER_CANCEL);
  const { id } = await ctx.params;
  const body = accCancelSchema.parse(await req.json());
  const expense = await cancelExpense(tenantId, id, body.reason);
  await audit({ action: 'ACC_EXPENSE_CANCEL', entity: 'ACC_EXPENSE', entityId: id, newValue: body });
  return ok(expense);
}, { actorTypes: ['TENANT_USER'] });
