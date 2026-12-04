import { and, eq, isNull, sql } from 'drizzle-orm';
import type { BankRecoQuery, SaveBankRecoInput } from '@pon/shared';
import { accLedgers, accVoucherLines, db } from '../../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { round2 } from './posting.service';
import { ensureAccountsSetup } from './setup.service';

/*
 * Bank reconciliation: tick off each bank entry with the date it shows on the
 * bank statement. Balance as per bank = balance as per books − deposits not
 * yet credited by the bank + cheques/payments not yet debited by the bank.
 * The opening balance is taken as already reconciled.
 */

type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0);
const money = (v: number) => round2(v).toFixed(2);

async function bankLedger(tenantId: string, ledgerId: string) {
  const ledger = await db.query.accLedgers.findFirst({
    where: and(eq(accLedgers.id, ledgerId), eq(accLedgers.tenantId, tenantId), isNull(accLedgers.deletedAt)),
  });
  if (!ledger) throw new NotFoundError('Ledger');
  if (ledger.kind !== 'BANK') throw new ConflictError('Bank reconciliation is only for bank ledgers');
  return ledger;
}

export async function getBankReco(tenantId: string, q: BankRecoQuery) {
  await ensureAccountsSetup(tenantId);
  const ledger = await bankLedger(tenantId, q.ledgerId);

  const result = await db.execute(sql`
    select x.id as line_id, v.id as voucher_id, v.voucher_type, v.voucher_number, to_char(v.voucher_date, 'YYYY-MM-DD') as voucher_date,
      v.narration, v.reference_number, x.debit, x.credit, to_char(x.bank_date, 'YYYY-MM-DD') as bank_date,
      (select string_agg(distinct ol.name, ', ') from acc_voucher_lines o join acc_ledgers ol on ol.id = o.ledger_id
        where o.voucher_id = v.id and o.ledger_id <> x.ledger_id) as against
    from acc_voucher_lines x join acc_vouchers v on v.id = x.voucher_id
    where x.tenant_id = ${tenantId} and x.ledger_id = ${ledger.id} and v.status = 'POSTED' and v.voucher_date <= ${q.asOf}
      and (x.bank_date is null or x.bank_date > ${q.asOf}
           ${q.showCleared ? sql`or x.bank_date > (${q.asOf}::date - interval '60 days')` : sql``})
    order by v.voucher_date, v.created_at, x.line_number`);
  const lines = result.rows as Row[];

  const [book] = (
    await db.execute(sql`
      select (case when l.opening_type = 'DR' then l.opening_balance else -l.opening_balance end)
        + coalesce((select sum(x.debit - x.credit) from acc_voucher_lines x join acc_vouchers v on v.id = x.voucher_id
                    where x.ledger_id = l.id and v.status = 'POSTED' and v.voucher_date <= ${q.asOf}), 0) as balance
      from acc_ledgers l where l.id = ${ledger.id}`)
  ).rows as Array<{ balance: string }>;

  let deposits = 0;
  let withdrawals = 0;
  const items = lines.map((r) => {
    const bankDate = (r.bank_date as string | null) ?? null;
    const pending = !bankDate || bankDate > q.asOf;
    if (pending) {
      deposits += num(r.debit);
      withdrawals += num(r.credit);
    }
    return {
      lineId: r.line_id as string,
      voucherId: r.voucher_id as string,
      voucherType: r.voucher_type as string,
      voucherNumber: r.voucher_number as string,
      voucherDate: r.voucher_date as string,
      narration: (r.narration as string | null) ?? null,
      referenceNumber: (r.reference_number as string | null) ?? null,
      against: (r.against as string | null) ?? null,
      deposit: money(num(r.debit)),
      withdrawal: money(num(r.credit)),
      bankDate,
      pending,
    };
  });

  const bookBalance = num(book?.balance);
  return {
    ledger: { id: ledger.id, name: ledger.name, bankName: ledger.bankName, accountNumber: ledger.accountNumber },
    asOf: q.asOf,
    bookBalance: money(bookBalance),
    depositsNotCleared: money(deposits),
    paymentsNotCleared: money(withdrawals),
    bankBalance: money(bookBalance - deposits + withdrawals),
    items,
  };
}

export async function saveBankReco(tenantId: string, input: SaveBankRecoInput) {
  const ids = [...new Set(input.rows.map((r) => r.lineId))];
  const found = (
    await db.execute(sql`
      select x.id, to_char(v.voucher_date, 'YYYY-MM-DD') as voucher_date, v.status, l.kind
      from acc_voucher_lines x join acc_vouchers v on v.id = x.voucher_id join acc_ledgers l on l.id = x.ledger_id
      where x.tenant_id = ${tenantId} and x.id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`)
  ).rows as Array<{ id: string; voucher_date: string; status: string; kind: string }>;
  const byId = new Map(found.map((f) => [f.id, f]));

  for (const r of input.rows) {
    const f = byId.get(r.lineId);
    if (!f) throw new NotFoundError('Bank entry');
    if (f.kind !== 'BANK') throw new ConflictError('Only bank entries can be reconciled');
    if (f.status !== 'POSTED') throw new ConflictError('A cancelled voucher cannot be reconciled');
    if (r.bankDate && r.bankDate < f.voucher_date) throw new ConflictError(`Bank date ${r.bankDate} is before the voucher date ${f.voucher_date}`);
  }

  await db.transaction(async (tx) => {
    for (const r of input.rows) {
      await tx.update(accVoucherLines).set({ bankDate: r.bankDate }).where(and(eq(accVoucherLines.id, r.lineId), eq(accVoucherLines.tenantId, tenantId)));
    }
  });
  return { updated: input.rows.length, cleared: input.rows.filter((r) => r.bankDate).length };
}
