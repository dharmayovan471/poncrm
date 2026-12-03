import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, gte, ilike, lte, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { CreateExpenseInput, ExpenseListQuery, PayExpenseInput } from '@pon/shared';
import { accExpenses, accGroups, accLedgers, accSettings, db } from '../../db';
import type { DbLike } from '../number-series.service';
import { ConflictError, NotFoundError } from '@/lib/http';
import { cancelVoucher, cr, createVoucher, dr, round2 } from './posting.service';
import { ensureAccountsSetup, systemLedger } from './setup.service';

/*
 * Daily expenses (EB, rent, tea, diesel...). Unlike auto-posting, this is
 * Accounts' own flow, so the expense and its voucher save together or not at
 * all.
 */

async function ledgerWithNature(conn: DbLike, tenantId: string, id: string) {
  const [row] = await conn
    .select({ id: accLedgers.id, name: accLedgers.name, kind: accLedgers.kind, nature: accGroups.nature, isActive: accLedgers.isActive })
    .from(accLedgers)
    .innerJoin(accGroups, eq(accGroups.id, accLedgers.groupId))
    .where(and(eq(accLedgers.id, id), eq(accLedgers.tenantId, tenantId), sql`${accLedgers.deletedAt} is null`))
    .limit(1);
  if (!row) throw new NotFoundError('Ledger');
  return row;
}

async function assertNotBeforeBooks(tenantId: string, date: string) {
  const s = await db.query.accSettings.findFirst({ where: eq(accSettings.tenantId, tenantId) });
  if (s && date < s.booksStartDate) {
    throw new ConflictError(`Date is before the books start date (${s.booksStartDate}). Enter it in opening balances instead.`);
  }
}

export async function createExpense(tenantId: string, input: CreateExpenseInput, userId: string) {
  await ensureAccountsSetup(tenantId);
  await assertNotBeforeBooks(tenantId, input.expenseDate);

  const head = await ledgerWithNature(db, tenantId, input.expenseLedgerId);
  if (head.nature !== 'EXPENSE') throw new ConflictError('Choose an expense ledger as the expense head');

  let counterId: string;
  if (input.paymentStatus === 'PAID') {
    const from = await ledgerWithNature(db, tenantId, input.paidFromLedgerId!);
    if (from.kind !== 'CASH' && from.kind !== 'BANK') throw new ConflictError('Paid from must be a cash or bank ledger');
    counterId = from.id;
  } else {
    const to = await ledgerWithNature(db, tenantId, input.creditorLedgerId!);
    if (to.nature !== 'LIABILITY') throw new ConflictError('Owed to must be a creditor (liability) ledger');
    counterId = to.id;
  }

  const taxable = round2(input.taxableAmount);
  const tax = round2((taxable * input.gstPercent) / 100);
  const igst = input.isInterState ? tax : 0;
  const cgst = input.isInterState ? 0 : round2(tax / 2);
  const sgst = input.isInterState ? 0 : round2(tax - cgst);
  const total = round2(taxable + tax);
  const id = randomUUID();

  return db.transaction(async (tx) => {
    const voucher = await createVoucher(tx, tenantId, {
      type: 'EXPENSE',
      date: input.expenseDate,
      narration: [head.name, input.payeeName, input.remarks].filter(Boolean).join(' - '),
      referenceNumber: input.billNumber,
      partyLedgerId: input.paymentStatus === 'UNPAID' ? counterId : null,
      lines: [
        dr(head.id, taxable),
        dr(await systemLedger(tx, tenantId, 'INPUT_CGST'), cgst),
        dr(await systemLedger(tx, tenantId, 'INPUT_SGST'), sgst),
        dr(await systemLedger(tx, tenantId, 'INPUT_IGST'), igst),
        cr(counterId, total),
      ],
      source: { type: 'EXPENSE', id },
      createdBy: userId,
    });

    const [row] = await tx
      .insert(accExpenses)
      .values({
        id,
        tenantId,
        expenseNumber: voucher.voucherNumber,
        expenseDate: input.expenseDate,
        expenseLedgerId: head.id,
        payeeName: input.payeeName,
        billNumber: input.billNumber,
        billDate: input.billDate,
        taxableAmount: taxable.toFixed(2),
        gstPercent: input.gstPercent.toFixed(2),
        isInterState: input.isInterState,
        cgstAmount: cgst.toFixed(2),
        sgstAmount: sgst.toFixed(2),
        igstAmount: igst.toFixed(2),
        totalAmount: total.toFixed(2),
        status: input.paymentStatus,
        paidFromLedgerId: input.paymentStatus === 'PAID' ? counterId : null,
        creditorLedgerId: input.paymentStatus === 'UNPAID' ? counterId : null,
        paidOn: input.paymentStatus === 'PAID' ? input.expenseDate : null,
        paidBy: input.paidBy,
        remarks: input.remarks,
        voucherId: voucher.id,
        createdBy: userId,
      })
      .returning();
    return row!;
  });
}

const headLedger = alias(accLedgers, 'head_ledger');
const fromLedger = alias(accLedgers, 'from_ledger');
const creditorLedger = alias(accLedgers, 'creditor_ledger');

const expenseColumns = {
  id: accExpenses.id,
  expenseNumber: accExpenses.expenseNumber,
  expenseDate: accExpenses.expenseDate,
  expenseLedgerId: accExpenses.expenseLedgerId,
  expenseLedgerName: headLedger.name,
  payeeName: accExpenses.payeeName,
  billNumber: accExpenses.billNumber,
  billDate: accExpenses.billDate,
  taxableAmount: accExpenses.taxableAmount,
  gstPercent: accExpenses.gstPercent,
  isInterState: accExpenses.isInterState,
  cgstAmount: accExpenses.cgstAmount,
  sgstAmount: accExpenses.sgstAmount,
  igstAmount: accExpenses.igstAmount,
  totalAmount: accExpenses.totalAmount,
  status: accExpenses.status,
  paidFromLedgerId: accExpenses.paidFromLedgerId,
  paidFromLedgerName: fromLedger.name,
  creditorLedgerId: accExpenses.creditorLedgerId,
  creditorLedgerName: creditorLedger.name,
  paidBy: accExpenses.paidBy,
  paidOn: accExpenses.paidOn,
  remarks: accExpenses.remarks,
  voucherId: accExpenses.voucherId,
  paymentVoucherId: accExpenses.paymentVoucherId,
  cancelledAt: accExpenses.cancelledAt,
  cancelReason: accExpenses.cancelReason,
  createdAt: accExpenses.createdAt,
};

function baseQuery() {
  return db
    .select(expenseColumns)
    .from(accExpenses)
    .innerJoin(headLedger, eq(headLedger.id, accExpenses.expenseLedgerId))
    .leftJoin(fromLedger, eq(fromLedger.id, accExpenses.paidFromLedgerId))
    .leftJoin(creditorLedger, eq(creditorLedger.id, accExpenses.creditorLedgerId));
}

export async function listExpenses(tenantId: string, query: ExpenseListQuery) {
  const conditions: SQL[] = [eq(accExpenses.tenantId, tenantId)];
  if (query.from) conditions.push(gte(accExpenses.expenseDate, query.from));
  if (query.to) conditions.push(lte(accExpenses.expenseDate, query.to));
  if (query.status) conditions.push(eq(accExpenses.status, query.status));
  if (query.expenseLedgerId) conditions.push(eq(accExpenses.expenseLedgerId, query.expenseLedgerId));
  if (query.search) {
    const like = `%${query.search}%`;
    conditions.push(or(ilike(accExpenses.expenseNumber, like), ilike(accExpenses.payeeName, like), ilike(accExpenses.billNumber, like), ilike(accExpenses.remarks, like))!);
  }
  const where = and(...conditions);

  const [items, [totals]] = await Promise.all([
    baseQuery()
      .where(where)
      .orderBy(desc(accExpenses.expenseDate), desc(accExpenses.createdAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({
        total: count(),
        amount: sql<string>`coalesce(sum(case when ${accExpenses.status} <> 'CANCELLED' then ${accExpenses.totalAmount} else 0 end), 0)`,
        unpaid: sql<string>`coalesce(sum(case when ${accExpenses.status} = 'UNPAID' then ${accExpenses.totalAmount} else 0 end), 0)`,
      })
      .from(accExpenses)
      .where(where),
  ]);
  const total = totals?.total ?? 0;
  return {
    items,
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    summary: { amount: totals?.amount ?? '0', unpaid: totals?.unpaid ?? '0' },
  };
}

export async function getExpense(tenantId: string, id: string) {
  const [row] = await baseQuery().where(and(eq(accExpenses.id, id), eq(accExpenses.tenantId, tenantId))).limit(1);
  if (!row) throw new NotFoundError('Expense');
  return row;
}

/** Settles an unpaid expense: Dr the creditor, Cr cash/bank. */
export async function payExpense(tenantId: string, id: string, input: PayExpenseInput, userId: string) {
  const exp = await db.query.accExpenses.findFirst({ where: and(eq(accExpenses.id, id), eq(accExpenses.tenantId, tenantId)) });
  if (!exp) throw new NotFoundError('Expense');
  if (exp.status !== 'UNPAID') throw new ConflictError('Only an unpaid expense can be paid');
  await assertNotBeforeBooks(tenantId, input.paymentDate);
  const from = await ledgerWithNature(db, tenantId, input.paidFromLedgerId);
  if (from.kind !== 'CASH' && from.kind !== 'BANK') throw new ConflictError('Paid from must be a cash or bank ledger');

  await db.transaction(async (tx) => {
    const voucher = await createVoucher(tx, tenantId, {
      type: 'PAYMENT',
      date: input.paymentDate,
      narration: `Payment of expense ${exp.expenseNumber}`,
      referenceNumber: input.referenceNumber,
      partyLedgerId: exp.creditorLedgerId,
      lines: [dr(exp.creditorLedgerId!, Number(exp.totalAmount)), cr(from.id, Number(exp.totalAmount))],
      source: { type: 'EXPENSE_PAYMENT', id: exp.id, number: exp.expenseNumber },
      createdBy: userId,
    });
    await tx
      .update(accExpenses)
      .set({ status: 'PAID', paidFromLedgerId: from.id, paidOn: input.paymentDate, paymentVoucherId: voucher.id, updatedAt: new Date() })
      .where(eq(accExpenses.id, id));
  });
  return getExpense(tenantId, id);
}

export async function cancelExpense(tenantId: string, id: string, reason: string) {
  const exp = await db.query.accExpenses.findFirst({ where: and(eq(accExpenses.id, id), eq(accExpenses.tenantId, tenantId)) });
  if (!exp) throw new NotFoundError('Expense');
  if (exp.status === 'CANCELLED') throw new ConflictError('Expense is already cancelled');
  await db.transaction(async (tx) => {
    if (exp.voucherId) await cancelVoucher(tx, tenantId, exp.voucherId, reason);
    if (exp.paymentVoucherId) await cancelVoucher(tx, tenantId, exp.paymentVoucherId, reason);
    await tx
      .update(accExpenses)
      .set({ status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason, updatedAt: new Date() })
      .where(eq(accExpenses.id, id));
  });
  return getExpense(tenantId, id);
}
