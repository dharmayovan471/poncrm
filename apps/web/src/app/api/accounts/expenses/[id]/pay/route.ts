import { PERMISSIONS, payExpenseSchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { payExpense } from '@/server/services/accounts/expense.service';

export const POST = withAuth<{ id: string }>(async (req, ctx) => {
  const { tenantId, userId } = await scope(PERMISSIONS.EXPENSE_CREATE);
  const { id } = await ctx.params;
  const body = payExpenseSchema.parse(await req.json());
  const expense = await payExpense(tenantId, id, body, userId);
  await audit({ action: 'ACC_EXPENSE_PAY', entity: 'ACC_EXPENSE', entityId: id, newValue: body });
  return ok(expense);
}, { actorTypes: ['TENANT_USER'] });
