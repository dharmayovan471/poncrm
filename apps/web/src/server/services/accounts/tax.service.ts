import { sql } from 'drizzle-orm';
import type { TdsReportQuery } from '@pon/shared';
import { db } from '../../db';
import { round2 } from './posting.service';
import { ensureAccountsSetup, systemLedger } from './setup.service';

/*
 * GST and TDS summaries, read straight from the books (posted vouchers on the
 * Input/Output GST and TDS ledgers). Good for the monthly working and for
 * checking against the portal; return-ready GSTR files come in Phase 3.
 */

type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0);
const money = (v: number) => round2(v).toFixed(2);

async function rows<T extends Row>(query: ReturnType<typeof sql>): Promise<T[]> {
  return (await db.execute(query)).rows as T[];
}

interface GstDocRow extends Row {
  id: string;
  voucher_type: string;
  voucher_number: string;
  voucher_date: string;
  source_number: string | null;
  reference_number: string | null;
  party_name: string | null;
  gstin: string | null;
  taxable: string;
  out_cgst: string;
  out_sgst: string;
  out_igst: string;
  in_cgst: string;
  in_sgst: string;
  in_igst: string;
  in_cess: string;
}

export async function gstSummary(tenantId: string, from: string, to: string) {
  await ensureAccountsSetup(tenantId);
  const docs = await rows<GstDocRow>(sql`
    select v.id, v.voucher_type, v.voucher_number, to_char(v.voucher_date, 'YYYY-MM-DD') as voucher_date,
      v.source_number, v.reference_number, p.name as party_name, p.gstin,
      abs(coalesce(sum(case when g.nature in ('INCOME', 'EXPENSE') and coalesce(l.system_key, '') <> 'ROUND_OFF' then x.debit - x.credit end), 0)) as taxable,
      coalesce(sum(case when l.system_key = 'OUTPUT_CGST' then x.credit - x.debit end), 0) as out_cgst,
      coalesce(sum(case when l.system_key = 'OUTPUT_SGST' then x.credit - x.debit end), 0) as out_sgst,
      coalesce(sum(case when l.system_key = 'OUTPUT_IGST' then x.credit - x.debit end), 0) as out_igst,
      coalesce(sum(case when l.system_key = 'INPUT_CGST' then x.debit - x.credit end), 0) as in_cgst,
      coalesce(sum(case when l.system_key = 'INPUT_SGST' then x.debit - x.credit end), 0) as in_sgst,
      coalesce(sum(case when l.system_key = 'INPUT_IGST' then x.debit - x.credit end), 0) as in_igst,
      coalesce(sum(case when l.system_key = 'INPUT_CESS' then x.debit - x.credit end), 0) as in_cess
    from acc_vouchers v
    join acc_voucher_lines x on x.voucher_id = v.id
    join acc_ledgers l on l.id = x.ledger_id
    join acc_groups g on g.id = l.group_id
    left join acc_ledgers p on p.id = v.party_ledger_id
    where v.tenant_id = ${tenantId} and v.status = 'POSTED' and v.voucher_date between ${from} and ${to}
      and exists (select 1 from acc_voucher_lines t join acc_ledgers tl on tl.id = t.ledger_id
                  where t.voucher_id = v.id and (tl.system_key like 'INPUT\\_%' or tl.system_key like 'OUTPUT\\_%'))
    group by v.id, p.id
    order by v.voucher_date, v.voucher_number`);

  const out = { cgst: 0, sgst: 0, igst: 0 };
  const inp = { cgst: 0, sgst: 0, igst: 0, cess: 0 };
  const byType = new Map<string, { voucherType: string; count: number; taxable: number; cgst: number; sgst: number; igst: number; cess: number; direction: 'OUTWARD' | 'INWARD' }>();
  const outward: unknown[] = [];
  const inward: unknown[] = [];

  for (const d of docs) {
    const o = { cgst: num(d.out_cgst), sgst: num(d.out_sgst), igst: num(d.out_igst) };
    const i = { cgst: num(d.in_cgst), sgst: num(d.in_sgst), igst: num(d.in_igst), cess: num(d.in_cess) };
    out.cgst += o.cgst;
    out.sgst += o.sgst;
    out.igst += o.igst;
    inp.cgst += i.cgst;
    inp.sgst += i.sgst;
    inp.igst += i.igst;
    inp.cess += i.cess;

    const isOut = o.cgst !== 0 || o.sgst !== 0 || o.igst !== 0;
    const tax = isOut ? { ...o, cess: 0 } : i;
    const key = `${isOut ? 'OUTWARD' : 'INWARD'}:${d.voucher_type}`;
    const t = byType.get(key) ?? { voucherType: d.voucher_type, count: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, direction: isOut ? 'OUTWARD' : 'INWARD' };
    t.count += 1;
    // Credit/debit notes reduce: their tax comes out negative, and so should their value.
    const sign = tax.cgst + tax.sgst + tax.igst + tax.cess < 0 ? -1 : 1;
    t.taxable += sign * num(d.taxable);
    t.cgst += tax.cgst;
    t.sgst += tax.sgst;
    t.igst += tax.igst;
    t.cess += tax.cess;
    byType.set(key, t);

    (isOut ? outward : inward).push({
      voucherId: d.id,
      voucherType: d.voucher_type,
      voucherNumber: d.voucher_number,
      documentNumber: d.source_number ?? d.reference_number ?? d.voucher_number,
      voucherDate: d.voucher_date,
      partyName: d.party_name,
      gstin: d.gstin,
      taxable: money(sign * num(d.taxable)),
      cgst: money(tax.cgst),
      sgst: money(tax.sgst),
      igst: money(tax.igst),
      cess: money(tax.cess),
      totalTax: money(tax.cgst + tax.sgst + tax.igst + tax.cess),
    });
  }

  const m = <T extends Record<string, number>>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, money(v)])) as Record<keyof T, string>;
  const outTotal = out.cgst + out.sgst + out.igst;
  const inTotal = inp.cgst + inp.sgst + inp.igst + inp.cess;
  return {
    from,
    to,
    output: { ...m(out), total: money(outTotal) },
    input: { ...m(inp), total: money(inTotal) },
    /** Head-wise output minus input, before the IGST/CGST/SGST set-off order is applied. */
    net: {
      cgst: money(out.cgst - inp.cgst),
      sgst: money(out.sgst - inp.sgst),
      igst: money(out.igst - inp.igst),
      total: money(outTotal - inTotal),
    },
    byType: [...byType.values()].map((t) => ({ ...t, taxable: money(t.taxable), cgst: money(t.cgst), sgst: money(t.sgst), igst: money(t.igst), cess: money(t.cess) })),
    outward,
    inward,
  };
}

interface TdsRow extends Row {
  id: string;
  voucher_type: string;
  voucher_number: string;
  voucher_date: string;
  narration: string | null;
  reference_number: string | null;
  party_ledger_id: string | null;
  party_name: string | null;
  tds: string;
  gross: string;
}

/**
 * TDS deducted (and deposited) in a period. PAYABLE: we deducted it from
 * suppliers/contractors and owe it to the government. RECEIVABLE: customers
 * deducted it from what they paid us; we claim it against our tax.
 */
export async function tdsReport(tenantId: string, q: TdsReportQuery) {
  await ensureAccountsSetup(tenantId);
  const key = q.side === 'PAYABLE' ? 'TDS_PAYABLE' : 'TDS_RECEIVABLE';
  const tdsLedger = await systemLedger(db, tenantId, key);
  /** Deduction increases the TDS ledger: credit for payable, debit for receivable. */
  const inc = q.side === 'PAYABLE' ? sql`x.credit - x.debit` : sql`x.debit - x.credit`;

  const entries = await rows<TdsRow>(sql`
    select v.id, v.voucher_type, v.voucher_number, to_char(v.voucher_date, 'YYYY-MM-DD') as voucher_date, v.narration, v.reference_number,
      v.party_ledger_id, p.name as party_name,
      coalesce(sum(case when x.ledger_id = ${tdsLedger} then ${inc} end), 0) as tds,
      abs(coalesce(sum(case when x.ledger_id = v.party_ledger_id then x.debit - x.credit end), 0)) as gross
    from acc_vouchers v
    join acc_voucher_lines x on x.voucher_id = v.id
    left join acc_ledgers p on p.id = v.party_ledger_id
    where v.tenant_id = ${tenantId} and v.status = 'POSTED' and v.voucher_date between ${q.from} and ${q.to}
      and exists (select 1 from acc_voucher_lines t where t.voucher_id = v.id and t.ledger_id = ${tdsLedger})
    group by v.id, p.id
    order by v.voucher_date, v.voucher_number`);

  const [bal] = await rows<{ opening: string; closing: string }>(sql`
    select
      (case when l.opening_type = 'DR' then l.opening_balance else -l.opening_balance end)
        + coalesce((select sum(x.debit - x.credit) from acc_voucher_lines x join acc_vouchers v on v.id = x.voucher_id
                    where x.ledger_id = l.id and v.status = 'POSTED' and v.voucher_date < ${q.from}), 0) as opening,
      (case when l.opening_type = 'DR' then l.opening_balance else -l.opening_balance end)
        + coalesce((select sum(x.debit - x.credit) from acc_voucher_lines x join acc_vouchers v on v.id = x.voucher_id
                    where x.ledger_id = l.id and v.status = 'POSTED' and v.voucher_date <= ${q.to}), 0) as closing
    from acc_ledgers l where l.id = ${tdsLedger}`);
  const sign = q.side === 'PAYABLE' ? -1 : 1;

  const deductions = entries.filter((e) => num(e.tds) > 0);
  const settlements = entries.filter((e) => num(e.tds) < 0);
  const parties = new Map<string, { ledgerId: string | null; name: string; count: number; gross: number; tds: number }>();
  for (const e of deductions) {
    const k = e.party_ledger_id ?? '-';
    const p = parties.get(k) ?? { ledgerId: e.party_ledger_id, name: e.party_name ?? '(no party)', count: 0, gross: 0, tds: 0 };
    p.count += 1;
    p.gross += num(e.gross);
    p.tds += num(e.tds);
    parties.set(k, p);
  }
  const shape = (e: TdsRow) => ({
    voucherId: e.id,
    voucherType: e.voucher_type,
    voucherNumber: e.voucher_number,
    voucherDate: e.voucher_date,
    partyName: e.party_name,
    narration: e.narration,
    referenceNumber: e.reference_number,
    gross: money(num(e.gross)),
    tds: money(Math.abs(num(e.tds))),
  });

  return {
    side: q.side,
    from: q.from,
    to: q.to,
    ledgerId: tdsLedger,
    opening: money(sign * num(bal?.opening)),
    deducted: money(deductions.reduce((s, e) => s + num(e.tds), 0)),
    settled: money(settlements.reduce((s, e) => s - num(e.tds), 0)),
    closing: money(sign * num(bal?.closing)),
    parties: [...parties.values()].sort((a, b) => b.tds - a.tds).map((p) => ({ ...p, gross: money(p.gross), tds: money(p.tds) })),
    deductions: deductions.map(shape),
    settlements: settlements.map(shape),
  };
}
