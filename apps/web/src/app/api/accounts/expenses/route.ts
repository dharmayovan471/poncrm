import type { NextRequest } from 'next/server';
import { PERMISSIONS, createExpenseSchema, expenseListQuerySchema } from '@pon/shared';
import { withAuth } from '@/server/middleware/with-auth';
import { accountsScope as scope } from '@/server/middleware/require-accounts';
import { audit } from '@/server/services/audit.service';
import { ok } from '@/lib/http';
import { createExpense, getExpense, listExpenses } from '@/server/services/accounts/expense.service';

export const GET = withAuth(async (req: NextRequest) => {
  const { tenantId } = await scope(PERMISSIONS.ACCOUNTS_VIEW);
  return ok(await listExpenses(tenantId, expenseListQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams))));
}, { actorTypes: ['TENANT_USER'] });

export const POST = withAuth(async (req: NextRequest) => {
  const { tenantId, userId } = await scope(PERMISSIONS.EXPENSE_CREATE);
  const body = createExpenseSchema.parse(await req.json());
  const expense = await createExpense(tenantId, body, userId);
  await audit({ action: 'ACC_EXPENSE_CREATE', entity: 'ACC_EXPENSE', entityId: expense.id, newValue: expense });
  return ok(await getExpense(tenantId, expense.id), 201);
}, { actorTypes: ['TENANT_USER'] });
