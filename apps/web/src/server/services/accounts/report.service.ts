import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { ACC_MANUAL_VOUCHER_TYPES, type DayBookQuery, type LedgerStatementQuery } from '@pon/shared';
import { accGroups, accLedgers, accPostingIssues, accVoucherLines, accVouchers, db, tenants, users } from '../../db';
import { NotFoundError } from '@/lib/http';
import { voucherAllocations } from './bill.service';
import { round2 } from './posting.service';
import { ensureAccountsSetup } from './setup.service';

type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0);
const money = (v: number) => round2(v).toFixed(2);

function dayBefore(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

async function rows<T extends Row>(query: ReturnType<typeof sql>): Promise<T[]> {
  const result = await db.execute(query);
  return result.rows as T[];
}

// ------------------------------------------------------------------ ledger

export async function ledgerStatement(tenantId: string, q: LedgerStatementQuery) {
  await ensureAccountsSetup(tenantId);
  const [ledger] = await db
    .select({
      id: accLedgers.id,
      code: accLedgers.code,
      name: accLedgers.name,
      kind: accLedgers.kind,
      groupName: accGroups.name,
      openingBalance: accLedgers.openingBalance,
      openingType: accLedgers.openingType,
    })
    .from(accLedgers)
    .innerJoin(accGroups, eq(accGroups.id, accLedgers.groupId))
    .where(and(eq(accLedgers.id, q.ledgerId), eq(accLedgers.tenantId, tenantId), isNull(accLedgers.deletedAt)))
    .limit(1);
  if (!ledger) throw new NotFoundError('Ledger');

  const [before] = await rows<{ amt: string }>(sql`
    select coalesce(sum(l.debit - l.credit), 0) as amt
    from acc_voucher_lines l join acc_vouchers v on v.id = l.voucher_id
    where l.ledger_id = ${q.ledgerId} and v.status = 'POSTED' and v.voucher_date < ${q.from}`);
  const openingSigned = (ledger.openingType === 'DR' ? 1 : -1) * num(ledger.openingBalance) + num(before?.amt);

  const entries = await rows<{
    voucher_id: string;
    voucher_number: string;
    voucher_type: string;
    voucher_date: string;
    narration: string | null;
    reference_number: string | null;
    debit: string;
    credit: string;
    against: string | null;
  }>(sql`
    select v.id as voucher_id, v.voucher_number, v.voucher_type, to_char(v.voucher_date, 'YYYY-MM-DD') as voucher_date,
           v.narration, v.reference_number, l.debit, l.credit,
           (select string_agg(distinct ol.name, ', ') from acc_voucher_lines x join acc_ledgers ol on ol.id = x.ledger_id
             where x.voucher_id = v.id and x.ledger_id <> l.ledger_id) as against
    from acc_voucher_lines l join acc_vouchers v on v.id = l.voucher_id
    where l.ledger_id = ${q.ledgerId} and v.status = 'POSTED' and v.voucher_date between ${q.from} and ${q.to}
    order by v.voucher_date, v.created_at, l.line_number`);

  let running = openingSigned;
  let totalDr = 0;
  let totalCr = 0;
  const lines = entries.map((e) => {
    const d = num(e.debit);
    const c = num(e.credit);
    totalDr += d;
    totalCr += c;
    running += d - c;
    return {
      voucherId: e.voucher_id,
      voucherNumber: e.voucher_number,
      voucherType: e.voucher_type,
      voucherDate: e.voucher_date,
      narration: e.narration,
      referenceNumber: e.reference_number,
      against: e.against,
      debit: money(d),
      credit: money(c),
      balance: money(running),
    };
  });

  return {
    ledger,
    from: q.from,
    to: q.to,
    opening: money(openingSigned),
    totalDebit: money(totalDr),
    totalCredit: money(totalCr),
    closing: money(running),
    lines,
  };
}

// --------------------------------------------------------------- day book

export async function dayBook(tenantId: string, q: DayBookQuery) {
  const conditions = [eq(accVouchers.tenantId, tenantId), sql`${accVouchers.voucherDate} between ${q.from} and ${q.to}`];
  if (q.voucherType) conditions.push(eq(accVouchers.voucherType, q.voucherType as 'PURCHASE'));

  const vouchers = await db
    .select({
      id: accVouchers.id,
      voucherType: accVouchers.voucherType,
      voucherNumber: accVouchers.voucherNumber,
      voucherDate: accVouchers.voucherDate,
      narration: accVouchers.narration,
      referenceNumber: accVouchers.referenceNumber,
      amount: accVouchers.amount,
      status: accVouchers.status,
      sourceType: accVouchers.sourceType,
      sourceNumber: accVouchers.sourceNumber,
      partyName: accLedgers.name,
    })
    .from(accVouchers)
    .leftJoin(accLedgers, eq(accLedgers.id, accVouchers.partyLedgerId))
    .where(and(...conditions))
    .orderBy(asc(accVouchers.voucherDate), asc(accVouchers.createdAt))
    .limit(2000);

  const total = vouchers.filter((v) => v.status === 'POSTED').reduce((s, v) => s + num(v.amount), 0);
  return { from: q.from, to: q.to, vouchers, total: money(total) };
}

export async function getVoucher(tenantId: string, id: string) {
  const [voucher] = await db
    .select({
      id: accVouchers.id,
      voucherType: accVouchers.voucherType,
      voucherNumber: accVouchers.voucherNumber,
      voucherDate: accVouchers.voucherDate,
      narration: accVouchers.narration,
      referenceNumber: accVouchers.referenceNumber,
      amount: accVouchers.amount,
      status: accVouchers.status,
      sourceType: accVouchers.sourceType,
      sourceId: accVouchers.sourceId,
      sourceNumber: accVouchers.sourceNumber,
      cancelledAt: accVouchers.cancelledAt,
      cancelReason: accVouchers.cancelReason,
      createdAt: accVouchers.createdAt,
      partyName: accLedgers.name,
    })
    .from(accVouchers)
    .leftJoin(accLedgers, eq(accLedgers.id, accVouchers.partyLedgerId))
    .where(and(eq(accVouchers.id, id), eq(accVouchers.tenantId, tenantId)))
    .limit(1);
  if (!voucher) throw new NotFoundError('Voucher');
  const lines = await db
    .select({
      id: accVoucherLines.id,
      lineNumber: accVoucherLines.lineNumber,
      ledgerId: accVoucherLines.ledgerId,
      ledgerName: accLedgers.name,
      debit: accVoucherLines.debit,
      credit: accVoucherLines.credit,
      narration: accVoucherLines.narration,
    })
    .from(accVoucherLines)
    .innerJoin(accLedgers, eq(accLedgers.id, accVoucherLines.ledgerId))
    .where(eq(accVoucherLines.voucherId, id))
    .orderBy(asc(accVoucherLines.lineNumber));
  const isManual = !voucher.sourceType && (ACC_MANUAL_VOUCHER_TYPES as readonly string[]).includes(voucher.voucherType);
  return { ...voucher, isManual, lines, ...(await voucherAllocations(tenantId, id)) };
}

/** A voucher plus the company letterhead, for printing. */
export async function voucherPrintData(tenantId: string, id: string) {
  const voucher = await getVoucher(tenantId, id);
  const [[company], [creator]] = await Promise.all([
    db
      .select({
        companyName: tenants.companyName,
        legalName: tenants.legalName,
        email: tenants.email,
        mobile: tenants.mobile,
        addressLine1: tenants.addressLine1,
        addressLine2: tenants.addressLine2,
        city: tenants.city,
        state: tenants.state,
        postalCode: tenants.postalCode,
        taxGstNumber: tenants.taxGstNumber,
        logoUrl: tenants.logoUrl,
      })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1),
    db
      .select({ firstName: users.firstName, lastName: users.lastName })
      .from(accVouchers)
      .innerJoin(users, eq(users.id, accVouchers.createdBy))
      .where(eq(accVouchers.id, id))
      .limit(1),
  ]);
  return { voucher, company: company ?? null, preparedBy: creator ? `${creator.firstName ?? ''} ${creator.lastName ?? ''}`.trim() : null };
}

// ----------------------------------------------------------- trial balance

interface LedgerTotalsRow extends Row {
  id: string;
  code: string;
  name: string;
  group_id: string;
  group_name: string;
  nature: string;
  is_direct: boolean;
  sort_order: number;
  opening: string;
  debit: string;
  credit: string;
}

async function ledgerTotals(tenantId: string, from: string, to: string) {
  return rows<LedgerTotalsRow>(sql`
    select l.id, l.code, l.name, g.id as group_id, g.name as group_name, g.nature, g.is_direct, g.sort_order,
      (case when l.opening_type = 'DR' then l.opening_balance else -l.opening_balance end)
        + coalesce(sum(case when v.voucher_date < ${from} then x.debit - x.credit end), 0) as opening,
      coalesce(sum(case when v.voucher_date between ${from} and ${to} then x.debit end), 0) as debit,
      coalesce(sum(case when v.voucher_date between ${from} and ${to} then x.credit end), 0) as credit
    from acc_ledgers l
    join acc_groups g on g.id = l.group_id
    left join acc_voucher_lines x on x.ledger_id = l.id
      and exists (select 1 from acc_vouchers v2 where v2.id = x.voucher_id and v2.status = 'POSTED' and v2.voucher_date <= ${to})
    left join acc_vouchers v on v.id = x.voucher_id
    where l.tenant_id = ${tenantId} and l.deleted_at is null
    group by l.id, g.id
    order by g.sort_order, g.name, l.name`);
}

export async function trialBalance(tenantId: string, from: string, to: string) {
  await ensureAccountsSetup(tenantId);
  const all = await ledgerTotals(tenantId, from, to);

  const groups = new Map<string, { groupId: string; groupName: string; nature: string; rows: unknown[]; closingDr: number; closingCr: number }>();
  let openingDiff = 0;
  let totDr = 0;
  let totCr = 0;
  let totOpen = 0;
  let periodDr = 0;
  let periodCr = 0;

  for (const r of all) {
    const opening = num(r.opening);
    const d = num(r.debit);
    const c = num(r.credit);
    const closing = round2(opening + d - c);
    openingDiff += opening;
    if (opening === 0 && d === 0 && c === 0) continue;
    totOpen += opening;
    periodDr += d;
    periodCr += c;
    if (closing >= 0) totDr += closing;
    else totCr -= closing;

    const g = groups.get(r.group_id) ?? { groupId: r.group_id, groupName: r.group_name, nature: r.nature, rows: [], closingDr: 0, closingCr: 0 };
    g.rows.push({ ledgerId: r.id, code: r.code, name: r.name, opening: money(opening), debit: money(d), credit: money(c), closing: money(closing) });
    if (closing >= 0) g.closingDr += closing;
    else g.closingCr -= closing;
    groups.set(r.group_id, g);
  }

  return {
    from,
    to,
    groups: [...groups.values()].map((g) => ({ ...g, closingDr: money(g.closingDr), closingCr: money(g.closingCr) })),
    totals: { opening: money(totOpen), debit: money(periodDr), credit: money(periodCr), closingDr: money(totDr), closingCr: money(totCr) },
    /** Non-zero when opening balances were entered one-sided: the books show it rather than hide it. */
    openingDifference: money(openingDiff),
  };
}

// ---------------------------------------------------------- profit & loss

/** Value of all stock on a date, at weighted-average cost, from the stock ledger's running balances. */
export async function stockValueAsOf(tenantId: string, onDate: string) {
  const [r] = await rows<{ value: string }>(sql`
    select coalesce(sum(s.stock_value), 0) as value from (
      select distinct on (product_id, warehouse_id) stock_value
      from stock_ledger
      where tenant_id = ${tenantId} and txn_date <= ${onDate}
      order by product_id, warehouse_id, created_at desc
    ) s`);
  return round2(num(r?.value));
}

export async function profitAndLoss(tenantId: string, from: string, to: string) {
  await ensureAccountsSetup(tenantId);
  const [totals, openingStock, closingStock, warnings] = await Promise.all([
    ledgerTotals(tenantId, from, to),
    stockValueAsOf(tenantId, dayBefore(from)),
    stockValueAsOf(tenantId, to),
    notInvoicedWarnings(tenantId, to),
  ]);

  type Section = { groupName: string; amount: number; ledgers: Array<{ ledgerId: string; name: string; amount: string }> };
  const sections: Record<'directExpense' | 'directIncome' | 'indirectExpense' | 'indirectIncome', Map<string, Section>> = {
    directExpense: new Map(),
    directIncome: new Map(),
    indirectExpense: new Map(),
    indirectIncome: new Map(),
  };

  for (const r of totals) {
    if (r.nature !== 'INCOME' && r.nature !== 'EXPENSE') continue;
    const movement = num(r.debit) - num(r.credit);
    const amount = r.nature === 'EXPENSE' ? movement : -movement;
    if (round2(amount) === 0) continue;
    const key = r.nature === 'EXPENSE' ? (r.is_direct ? 'directExpense' : 'indirectExpense') : r.is_direct ? 'directIncome' : 'indirectIncome';
    const s = sections[key].get(r.group_id) ?? { groupName: r.group_name, amount: 0, ledgers: [] };
    s.amount += amount;
    s.ledgers.push({ ledgerId: r.id, name: r.name, amount: money(amount) });
    sections[key].set(r.group_id, s);
  }

  const sum = (m: Map<string, Section>) => [...m.values()].reduce((t, s) => t + s.amount, 0);
  const out = (m: Map<string, Section>) => [...m.values()].map((s) => ({ ...s, amount: money(s.amount) }));

  const directExpense = sum(sections.directExpense);
  const directIncome = sum(sections.directIncome);
  const indirectExpense = sum(sections.indirectExpense);
  const indirectIncome = sum(sections.indirectIncome);
  const grossProfit = directIncome + closingStock - openingStock - directExpense;
  const netProfit = grossProfit + indirectIncome - indirectExpense;

  return {
    from,
    to,
    trading: {
      openingStock: money(openingStock),
      closingStock: money(closingStock),
      directExpenses: out(sections.directExpense),
      directIncomes: out(sections.directIncome),
      grossProfit: money(grossProfit),
    },
    profitAndLoss: {
      indirectExpenses: out(sections.indirectExpense),
      indirectIncomes: out(sections.indirectIncome),
      netProfit: money(netProfit),
    },
    warnings,
  };
}

/** Stock already moved but not yet billed — the P&L for the period is incomplete until they are invoiced. */
async function notInvoicedWarnings(tenantId: string, to: string) {
  const [r] = await rows<{ grns: number; deliveries: number; unposted: number }>(sql`
    select
      (select count(*)::int from goods_receipt_notes g
        where g.tenant_id = ${tenantId} and g.status = 'POSTED' and g.grn_date <= ${to}
          and not exists (select 1 from purchase_invoices pi where pi.grn_id = g.id and pi.status <> 'CANCELLED' and pi.deleted_at is null)) as grns,
      (select count(*)::int from deliveries d
        where d.tenant_id = ${tenantId} and d.status = 'POSTED' and d.delivery_date <= ${to}
          and not exists (select 1 from sales_invoices si where si.delivery_id = d.id and si.status <> 'CANCELLED' and si.deleted_at is null)) as deliveries,
      (select count(*)::int from acc_posting_issues i where i.tenant_id = ${tenantId} and i.resolved_at is null) as unposted`);
  return { grnsNotInvoiced: r?.grns ?? 0, deliveriesNotInvoiced: r?.deliveries ?? 0, unpostedDocuments: r?.unposted ?? 0 };
}

// ----------------------------------------------------------- balance sheet

interface BsNode {
  groupId: string;
  name: string;
  amount: number;
  ledgers: Array<{ ledgerId: string; name: string; amount: number }>;
  children: BsNode[];
}

/**
 * Balance Sheet as of a date, Tally layout: Capital and Liabilities (with the
 * Profit & Loss A/c since books start) on one side, Assets (with closing stock
 * at weighted-average cost from inventory) on the other. A gap between the
 * two sides is shown as "Difference in opening balances", never hidden.
 */
export async function balanceSheet(tenantId: string, asOf: string) {
  const settings = await ensureAccountsSetup(tenantId);
  const from = settings.booksStartDate < asOf ? settings.booksStartDate : asOf;
  const [totals, groups, pl] = await Promise.all([
    ledgerTotals(tenantId, from, asOf),
    db.select({ id: accGroups.id, name: accGroups.name, parentId: accGroups.parentId, nature: accGroups.nature, sortOrder: accGroups.sortOrder })
      .from(accGroups)
      .where(eq(accGroups.tenantId, tenantId)),
    profitAndLoss(tenantId, from, asOf),
  ]);

  const nodes = new Map<string, BsNode & { parentId: string | null; nature: string; sortOrder: number }>();
  for (const g of groups) nodes.set(g.id, { groupId: g.id, name: g.name, amount: 0, ledgers: [], children: [], parentId: g.parentId, nature: g.nature, sortOrder: g.sortOrder });

  for (const r of totals) {
    if (r.nature === 'INCOME' || r.nature === 'EXPENSE') continue;
    const closing = round2(num(r.opening) + num(r.debit) - num(r.credit));
    if (closing === 0) continue;
    // Assets read Dr-positive; capital and liabilities Cr-positive.
    const amount = r.nature === 'ASSET' ? closing : -closing;
    nodes.get(r.group_id)?.ledgers.push({ ledgerId: r.id, name: r.name, amount });
  }

  const roots: Array<BsNode & { nature: string; sortOrder: number }> = [];
  for (const n of nodes.values()) {
    if (n.parentId && nodes.has(n.parentId)) nodes.get(n.parentId)!.children.push(n);
    else roots.push(n);
  }
  const total = (n: BsNode): number => {
    n.amount = round2(n.ledgers.reduce((t, l) => t + l.amount, 0) + n.children.reduce((t, c) => t + total(c), 0));
    return n.amount;
  };
  const prune = (n: BsNode): boolean => {
    n.children = n.children.filter(prune);
    return n.ledgers.length > 0 || n.children.length > 0;
  };
  const shape = (n: BsNode): unknown => ({
    groupId: n.groupId,
    name: n.name,
    amount: money(n.amount),
    ledgers: n.ledgers.sort((a, b) => a.name.localeCompare(b.name)).map((l) => ({ ...l, amount: money(l.amount) })),
    children: n.children.map(shape),
  });
  roots.forEach(total);
  const side = (natures: string[]) => roots.filter((r) => natures.includes(r.nature) && prune(r)).sort((a, b) => a.sortOrder - b.sortOrder);

  const liabilities = side(['EQUITY', 'LIABILITY']);
  const assets = side(['ASSET']);
  const netProfit = num(pl.profitAndLoss.netProfit);
  const closingStock = num(pl.trading.closingStock);
  const totalLiabilities = round2(liabilities.reduce((t, n) => t + n.amount, 0) + netProfit);
  const totalAssets = round2(assets.reduce((t, n) => t + n.amount, 0) + closingStock);
  const difference = round2(totalAssets - totalLiabilities);

  return {
    asOf,
    from,
    liabilities: liabilities.map(shape),
    assets: assets.map(shape),
    netProfit: money(netProfit),
    closingStock: money(closingStock),
    openingStock: pl.trading.openingStock,
    /** Positive: assets side is bigger, so the difference sits on the liabilities side. */
    difference: money(difference),
    totalLiabilities: money(totalLiabilities + Math.max(difference, 0)),
    totalAssets: money(totalAssets + Math.max(-difference, 0)),
    warnings: pl.warnings,
  };
}

// ------------------------------------------------------------------- home

export async function accountsSummary(tenantId: string) {
  await ensureAccountsSetup(tenantId);
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const today = now.toISOString().slice(0, 10);

  const [money_, [month], [parties], [unposted]] = await Promise.all([
    rows<{ id: string; name: string; kind: string; balance: string }>(sql`
      select l.id, l.name, l.kind,
        (case when l.opening_type = 'DR' then l.opening_balance else -l.opening_balance end)
          + coalesce((select sum(x.debit - x.credit) from acc_voucher_lines x join acc_vouchers v on v.id = x.voucher_id
                      where x.ledger_id = l.id and v.status = 'POSTED'), 0) as balance
      from acc_ledgers l
      where l.tenant_id = ${tenantId} and l.deleted_at is null and l.is_active and l.kind in ('CASH', 'BANK')
      order by l.kind, l.name`),
    rows<{ sales: string; purchases: string; expenses: string }>(sql`
      select
        coalesce(sum(case when g.nature = 'INCOME' and g.is_direct then x.credit - x.debit end), 0) as sales,
        coalesce(sum(case when g.code = 'PURCHASE_ACCOUNTS' or (g.nature = 'EXPENSE' and g.is_direct and g.parent_id is not null
                          and exists (select 1 from acc_groups p where p.id = g.parent_id and p.code = 'PURCHASE_ACCOUNTS'))
                     then x.debit - x.credit end), 0) as purchases,
        coalesce(sum(case when g.nature = 'EXPENSE' and g.code <> 'PURCHASE_ACCOUNTS' then x.debit - x.credit end), 0) as expenses
      from acc_voucher_lines x
      join acc_vouchers v on v.id = x.voucher_id and v.status = 'POSTED' and v.voucher_date between ${monthStart} and ${today}
      join acc_ledgers l on l.id = x.ledger_id
      join acc_groups g on g.id = l.group_id
      where x.tenant_id = ${tenantId}`),
    rows<{ receivable: string; payable: string }>(sql`
      select
        coalesce(sum(case when kind = 'CUSTOMER' and bal > 0 then bal end), 0) as receivable,
        coalesce(sum(case when kind = 'SUPPLIER' and bal < 0 then -bal end), 0) as payable
      from (
        select l.kind,
          (case when l.opening_type = 'DR' then l.opening_balance else -l.opening_balance end)
            + coalesce((select sum(x.debit - x.credit) from acc_voucher_lines x join acc_vouchers v on v.id = x.voucher_id
                        where x.ledger_id = l.id and v.status = 'POSTED'), 0) as bal
        from acc_ledgers l
        where l.tenant_id = ${tenantId} and l.deleted_at is null and l.kind in ('CUSTOMER', 'SUPPLIER')
      ) t`),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(accPostingIssues)
      .where(and(eq(accPostingIssues.tenantId, tenantId), isNull(accPostingIssues.resolvedAt))),
  ]);

  return {
    monthStart,
    today,
    cashAndBank: money_.map((m) => ({ ...m, balance: money(num(m.balance)) })),
    month: { sales: money(num(month?.sales)), purchases: money(num(month?.purchases)), expenses: money(num(month?.expenses)) },
    receivable: money(num(parties?.receivable)),
    payable: money(num(parties?.payable)),
    unpostedDocuments: unposted?.n ?? 0,
  };
}

export async function listPostingIssues(tenantId: string, includeResolved: boolean) {
  return db
    .select()
    .from(accPostingIssues)
    .where(and(eq(accPostingIssues.tenantId, tenantId), includeResolved ? undefined : isNull(accPostingIssues.resolvedAt)))
    .orderBy(desc(accPostingIssues.lastAttemptAt))
    .limit(500);
}
