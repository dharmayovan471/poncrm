import { and, eq, sql } from 'drizzle-orm';
import { ACC_AGEING_BUCKETS, type AccAgeingBucket, type AccSourceType, type BillListQuery, type OutstandingQuery } from '@pon/shared';
import { accBillAllocations, accLedgers, accVouchers, db } from '../../db';
import type { DbLike } from '../number-series.service';
import { ConflictError, NotFoundError } from '@/lib/http';
import { findSourceVoucher, round2 } from './posting.service';
import { ensureAccountsSetup } from './setup.service';

/*
 * Bill-wise accounting (Tally's "Agst Ref").
 *
 * A bill is a posted PURCHASE / SALES / EXPENSE / JOURNAL voucher that puts a
 * party in debt: it credits a liability ledger (we owe a supplier) or debits
 * an asset ledger (a customer owes us). Payments, receipts, debit/credit notes
 * and journals settle bills through acc_bill_allocations. Whatever part of a
 * party's balance no open bill explains is "on account" (opening balance,
 * advance, unallocated payment).
 */

export const BILL_VOUCHER_TYPES = ['PURCHASE', 'SALES', 'EXPENSE', 'JOURNAL'] as const;

type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0);
const money = (v: number) => round2(v).toFixed(2);

async function rows<T extends Row>(conn: DbLike, query: ReturnType<typeof sql>): Promise<T[]> {
  const result = await conn.execute(query);
  return result.rows as T[];
}

interface BillRow extends Row {
  id: string;
  ledger_id: string;
  voucher_type: string;
  voucher_number: string;
  voucher_date: string;
  due_date: string;
  reference_number: string | null;
  narration: string | null;
  source_type: string | null;
  source_number: string | null;
  amount: string;
  settled: string;
}

/**
 * Bills for the given ledgers as of a date, with what is settled so far.
 * `side` is worked out per ledger from its group's nature: liability ledgers
 * carry bills on the credit side, asset ledgers on the debit side.
 */
async function billRows(
  conn: DbLike,
  tenantId: string,
  ledgerIds: string[] | null,
  asOf: string,
  lockBillIds?: string[],
  /** Count settlements dated up to here (default: asOf). Validation counts every live one. */
  settledAsOf = asOf,
) {
  const ledgerFilter = ledgerIds ? sql`and x.ledger_id in (${sql.join(ledgerIds.map((id) => sql`${id}`), sql`, `)})` : sql``;
  const billFilter = lockBillIds ? sql`and v.id in (${sql.join(lockBillIds.map((id) => sql`${id}`), sql`, `)})` : sql``;
  return rows<BillRow>(conn, sql`
    with bill_lines as (
      select v.id, x.ledger_id, v.voucher_type, v.voucher_number, v.voucher_date, v.reference_number, v.narration,
             v.source_type, v.source_id, v.source_number,
             sum(case when g.nature = 'LIABILITY' or g.nature = 'EQUITY' then x.credit - x.debit else x.debit - x.credit end) as amount
      from acc_vouchers v
      join acc_voucher_lines x on x.voucher_id = v.id
      join acc_ledgers l on l.id = x.ledger_id
      join acc_groups g on g.id = l.group_id
      where v.tenant_id = ${tenantId} and v.status = 'POSTED' and v.voucher_date <= ${asOf}
        and v.voucher_type in ('PURCHASE', 'SALES', 'EXPENSE', 'JOURNAL')
        and g.nature in ('ASSET', 'LIABILITY')
        ${ledgerFilter} ${billFilter}
      group by v.id, x.ledger_id
      having sum(case when g.nature = 'LIABILITY' or g.nature = 'EQUITY' then x.credit - x.debit else x.debit - x.credit end) > 0
    )
    select b.id, b.ledger_id, b.voucher_type, b.voucher_number,
           to_char(b.voucher_date, 'YYYY-MM-DD') as voucher_date,
           to_char(coalesce(pi.due_date, si.due_date, b.voucher_date), 'YYYY-MM-DD') as due_date,
           coalesce(b.reference_number, pi.supplier_invoice_number) as reference_number,
           b.narration, b.source_type, b.source_number, b.amount,
           coalesce((select sum(a.amount) from acc_bill_allocations a join acc_vouchers s on s.id = a.voucher_id
                     where a.bill_voucher_id = b.id and a.ledger_id = b.ledger_id and s.status = 'POSTED' and s.voucher_date <= ${settledAsOf}), 0) as settled
    from bill_lines b
    left join purchase_invoices pi on b.source_type = 'PURCHASE_INVOICE' and pi.id = b.source_id
    left join sales_invoices si on b.source_type = 'SALES_INVOICE' and si.id = b.source_id
    order by b.voucher_date, b.voucher_number`);
}

function daysBetween(fromIso: string, toIso: string) {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

function bucketFor(ageDays: number): AccAgeingBucket {
  return (ACC_AGEING_BUCKETS.find((b) => ageDays >= b.min && ageDays <= b.max) ?? ACC_AGEING_BUCKETS[0]).key;
}

function shapeBill(b: BillRow, asOf: string) {
  const amount = num(b.amount);
  const settled = Math.min(num(b.settled), amount);
  const age = Math.max(0, daysBetween(b.voucher_date, asOf));
  return {
    billVoucherId: b.id,
    ledgerId: b.ledger_id,
    voucherType: b.voucher_type,
    voucherNumber: b.voucher_number,
    billNumber: b.source_number ?? b.voucher_number,
    referenceNumber: b.reference_number,
    narration: b.narration,
    billDate: b.voucher_date,
    dueDate: b.due_date,
    ageDays: age,
    overdueDays: Math.max(0, daysBetween(b.due_date, asOf)),
    bucket: bucketFor(age),
    amount: money(amount),
    settled: money(settled),
    pending: money(amount - settled),
  };
}

export type OpenBill = ReturnType<typeof shapeBill>;

/** A party's bills (open ones by default), oldest first. */
export async function listBills(tenantId: string, q: BillListQuery) {
  await ensureAccountsSetup(tenantId);
  const ledger = await db.query.accLedgers.findFirst({ where: and(eq(accLedgers.id, q.ledgerId), eq(accLedgers.tenantId, tenantId)) });
  if (!ledger) throw new NotFoundError('Ledger');
  const asOf = q.asOf ?? new Date().toISOString().slice(0, 10);
  const bills = (await billRows(db, tenantId, [q.ledgerId], asOf)).map((b) => shapeBill(b, asOf));
  return q.includeSettled ? bills : bills.filter((b) => num(b.pending) > 0);
}

// ------------------------------------------------------------ allocations

export interface AllocationRequest {
  ledgerId: string;
  /** The voucher line's side on that ledger. */
  side: 'DR' | 'CR';
  billVoucherId: string;
  amount: number;
}

/**
 * Checks and saves allocations for a voucher just written in `tx`. Bills are
 * locked so two payments cannot both settle the last rupee of the same bill.
 */
export async function saveAllocations(tx: DbLike, tenantId: string, voucherId: string, voucherDate: string, requests: AllocationRequest[]) {
  if (requests.length === 0) return;
  const billIds = [...new Set(requests.map((r) => r.billVoucherId))];
  await tx.execute(sql`select id from acc_vouchers where tenant_id = ${tenantId} and id in (${sql.join(billIds.map((id) => sql`${id}`), sql`, `)}) for update`);

  const ledgerIds = [...new Set(requests.map((r) => r.ledgerId))];
  const bills = new Map((await billRows(tx, tenantId, ledgerIds, voucherDate, billIds, '9999-12-31')).map((b) => [`${b.id}:${b.ledger_id}`, b]));
  const natures = new Map(
    (
      await rows<{ id: string; nature: string }>(tx, sql`
        select l.id, g.nature from acc_ledgers l join acc_groups g on g.id = l.group_id
        where l.tenant_id = ${tenantId} and l.id in (${sql.join(ledgerIds.map((id) => sql`${id}`), sql`, `)})`)
    ).map((r) => [r.id, r.nature]),
  );

  const used = new Map<string, number>();
  for (const r of requests) {
    const key = `${r.billVoucherId}:${r.ledgerId}`;
    const bill = bills.get(key);
    if (!bill) throw new ConflictError('A selected bill is not an open bill of this party on or before the voucher date');
    const nature = natures.get(r.ledgerId);
    const settlingSide = nature === 'LIABILITY' || nature === 'EQUITY' ? 'DR' : 'CR';
    if (r.side !== settlingSide) {
      throw new ConflictError(`Bills can only be settled from the ${settlingSide === 'DR' ? 'debit' : 'credit'} side of ${bill.voucher_number}'s party`);
    }
    const pending = num(bill.amount) - num(bill.settled) - (used.get(key) ?? 0);
    if (r.amount - pending > 0.005) {
      throw new ConflictError(`Only ${money(pending)} is pending on ${bill.source_number ?? bill.voucher_number}`);
    }
    used.set(key, (used.get(key) ?? 0) + r.amount);
  }

  const merged = new Map<string, AllocationRequest>();
  for (const r of requests) {
    const key = `${r.billVoucherId}:${r.ledgerId}`;
    const prev = merged.get(key);
    merged.set(key, prev ? { ...prev, amount: prev.amount + r.amount } : { ...r });
  }
  await tx.insert(accBillAllocations).values(
    [...merged.values()].map((r) => ({
      tenantId,
      voucherId,
      billVoucherId: r.billVoucherId,
      ledgerId: r.ledgerId,
      amount: round2(r.amount).toFixed(2),
    })),
  );
}

/**
 * Links an automatically posted settlement (supplier payment, customer
 * receipt, debit note) to the invoice it was made against, once both
 * vouchers exist. Idempotent; never throws, because it runs inside posting
 * hooks.
 */
export async function linkSourceSettlement(
  tenantId: string,
  settle: { type: AccSourceType; id: string },
  bill: { type: AccSourceType; id: string },
) {
  try {
    const [s, b] = await Promise.all([
      findSourceVoucher(db, tenantId, settle.type, settle.id),
      findSourceVoucher(db, tenantId, bill.type, bill.id),
    ]);
    if (!s || !b || !s.partyLedgerId || s.partyLedgerId !== b.partyLedgerId) return;
    await linkVouchers(db, tenantId, s.id, b.id, s.partyLedgerId, s.voucherDate);
  } catch (error) {
    console.error('[accounts] could not link settlement to bill', error);
  }
}

/** Allocates as much of `settleVoucherId`'s party amount as the bill still has pending. */
export async function linkVouchers(conn: DbLike, tenantId: string, settleVoucherId: string, billVoucherId: string, ledgerId: string, settleDate: string) {
  const existing = await conn
    .select({ id: accBillAllocations.id })
    .from(accBillAllocations)
    .where(and(eq(accBillAllocations.voucherId, settleVoucherId), eq(accBillAllocations.billVoucherId, billVoucherId)))
    .limit(1);
  if (existing.length) return;

  const [[line], [bill]] = await Promise.all([
    rows<{ amt: string }>(conn, sql`
      select abs(coalesce(sum(debit - credit), 0)) as amt from acc_voucher_lines
      where voucher_id = ${settleVoucherId} and ledger_id = ${ledgerId}`),
    billRows(conn, tenantId, [ledgerId], '9999-12-31', [billVoucherId]),
  ]);
  if (!bill) return;
  const amount = round2(Math.min(num(line?.amt), num(bill.amount) - num(bill.settled)));
  if (amount <= 0 || bill.voucher_date > settleDate) return;
  await conn
    .insert(accBillAllocations)
    .values({ tenantId, voucherId: settleVoucherId, billVoucherId, ledgerId, amount: amount.toFixed(2) })
    .onConflictDoNothing();
}

/** What a voucher settles, and what has settled it (for the voucher view). */
export async function voucherAllocations(tenantId: string, voucherId: string) {
  const settles = await rows<{ id: string; voucher_number: string; source_number: string | null; ledger_name: string; amount: string; status: string }>(db, sql`
    select a.bill_voucher_id as id, b.voucher_number, b.source_number, l.name as ledger_name, a.amount, b.status
    from acc_bill_allocations a join acc_vouchers b on b.id = a.bill_voucher_id join acc_ledgers l on l.id = a.ledger_id
    where a.tenant_id = ${tenantId} and a.voucher_id = ${voucherId}
    order by b.voucher_date`);
  const settledBy = await rows<{ id: string; voucher_number: string; voucher_type: string; voucher_date: string; amount: string; status: string }>(db, sql`
    select a.voucher_id as id, s.voucher_number, s.voucher_type, to_char(s.voucher_date, 'YYYY-MM-DD') as voucher_date, a.amount, s.status
    from acc_bill_allocations a join acc_vouchers s on s.id = a.voucher_id
    where a.tenant_id = ${tenantId} and a.bill_voucher_id = ${voucherId}
    order by s.voucher_date`);
  return {
    settles: settles.map((r) => ({ billVoucherId: r.id, billNumber: r.source_number ?? r.voucher_number, ledgerName: r.ledger_name, amount: money(num(r.amount)), billCancelled: r.status !== 'POSTED' })),
    settledBy: settledBy.map((r) => ({ voucherId: r.id, voucherNumber: r.voucher_number, voucherType: r.voucher_type, voucherDate: r.voucher_date, amount: money(num(r.amount)), cancelled: r.status !== 'POSTED' })),
  };
}

// ------------------------------------------------------------ outstanding

/**
 * Who owes what, as of a date: one row per party with its open bills aged
 * into buckets, plus the on-account part. PAYABLE = Sundry Creditors (and
 * sub-groups), RECEIVABLE = Sundry Debtors.
 */
export async function outstanding(tenantId: string, q: OutstandingQuery) {
  await ensureAccountsSetup(tenantId);
  const groupCode = q.side === 'PAYABLE' ? 'SUNDRY_CREDITORS' : 'SUNDRY_DEBTORS';
  /** +1 turns a signed (Dr-positive) balance into "amount outstanding". */
  const sign = q.side === 'PAYABLE' ? -1 : 1;

  const parties = await rows<{ id: string; code: string; name: string; group_name: string; balance: string }>(db, sql`
    with recursive tree as (
      select id from acc_groups where tenant_id = ${tenantId} and code = ${groupCode}
      union all
      select g.id from acc_groups g join tree t on g.parent_id = t.id
    )
    select l.id, l.code, l.name, g.name as group_name,
      (case when l.opening_type = 'DR' then l.opening_balance else -l.opening_balance end)
        + coalesce((select sum(x.debit - x.credit) from acc_voucher_lines x join acc_vouchers v on v.id = x.voucher_id
                    where x.ledger_id = l.id and v.status = 'POSTED' and v.voucher_date <= ${q.asOf}), 0) as balance
    from acc_ledgers l join acc_groups g on g.id = l.group_id
    where l.tenant_id = ${tenantId} and l.deleted_at is null and l.group_id in (select id from tree)
    order by l.name`);
  if (parties.length === 0) return { side: q.side, asOf: q.asOf, parties: [], totals: emptyTotals() };

  const bills = (await billRows(db, tenantId, parties.map((p) => p.id), q.asOf)).map((b) => shapeBill(b, q.asOf)).filter((b) => num(b.pending) > 0);
  const byLedger = new Map<string, OpenBill[]>();
  for (const b of bills) byLedger.set(b.ledgerId, [...(byLedger.get(b.ledgerId) ?? []), b]);

  const totals = emptyTotalsNum();
  const out = [];
  for (const p of parties) {
    const open = byLedger.get(p.id) ?? [];
    const balance = round2(sign * num(p.balance));
    if (balance === 0 && open.length === 0) continue;
    const buckets = Object.fromEntries(ACC_AGEING_BUCKETS.map((b) => [b.key, 0])) as Record<AccAgeingBucket, number>;
    let pending = 0;
    let overdue = 0;
    for (const b of open) {
      buckets[b.bucket] += num(b.pending);
      pending += num(b.pending);
      if (b.overdueDays > 0) overdue += num(b.pending);
    }
    const onAccount = round2(balance - pending);
    out.push({
      ledgerId: p.id,
      code: p.code,
      name: p.name,
      groupName: p.group_name,
      billCount: open.length,
      buckets: Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, money(v)])) as Record<AccAgeingBucket, string>,
      pendingBills: money(pending),
      overdue: money(overdue),
      onAccount: money(onAccount),
      balance: money(balance),
      oldestBillDate: open[0]?.billDate ?? null,
    });
    for (const b of ACC_AGEING_BUCKETS) totals.buckets[b.key] += buckets[b.key];
    totals.pendingBills += pending;
    totals.overdue += overdue;
    totals.onAccount += onAccount;
    totals.balance += balance;
  }
  out.sort((a, b) => num(b.balance) - num(a.balance));

  return {
    side: q.side,
    asOf: q.asOf,
    parties: out,
    totals: {
      buckets: Object.fromEntries(Object.entries(totals.buckets).map(([k, v]) => [k, money(v)])) as Record<AccAgeingBucket, string>,
      pendingBills: money(totals.pendingBills),
      overdue: money(totals.overdue),
      onAccount: money(totals.onAccount),
      balance: money(totals.balance),
    },
  };
}

function emptyTotalsNum() {
  return {
    buckets: Object.fromEntries(ACC_AGEING_BUCKETS.map((b) => [b.key, 0])) as Record<AccAgeingBucket, number>,
    pendingBills: 0,
    overdue: 0,
    onAccount: 0,
    balance: 0,
  };
}

function emptyTotals() {
  const t = emptyTotalsNum();
  return {
    buckets: Object.fromEntries(Object.keys(t.buckets).map((k) => [k, '0.00'])) as Record<AccAgeingBucket, string>,
    pendingBills: '0.00',
    overdue: '0.00',
    onAccount: '0.00',
    balance: '0.00',
  };
}

/** True if any posted voucher still settles this bill (used before cancelling a bill voucher by hand). */
export async function liveSettlementsOf(conn: DbLike, tenantId: string, billVoucherId: string) {
  const r = await conn
    .select({ n: sql<number>`count(*)::int` })
    .from(accBillAllocations)
    .innerJoin(accVouchers, eq(accVouchers.id, accBillAllocations.voucherId))
    .where(and(eq(accBillAllocations.tenantId, tenantId), eq(accBillAllocations.billVoucherId, billVoucherId), eq(accVouchers.status, 'POSTED')));
  return r[0]?.n ?? 0;
}
