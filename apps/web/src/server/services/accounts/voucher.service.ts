import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { ACC_MANUAL_VOUCHER_TYPES, type CreateVoucherInput } from '@pon/shared';
import { accGroups, accLedgers, accVouchers, db } from '../../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { liveSettlementsOf, saveAllocations, type AllocationRequest } from './bill.service';
import { cancelVoucher, cr, createVoucher, dr } from './posting.service';
import { assertNotBeforeBooks, ensureAccountsSetup } from './setup.service';

/*
 * Hand-entered vouchers: Payment, Receipt, Contra, Journal, Debit Note and
 * Credit Note. Accounts' own flow — nothing in Purchase or Sales reads them.
 * Supplier payments made from Purchase → Invoices still post on their own;
 * these are for everything else (advances, on-account payments, settling
 * several bills at once, bank transfers, adjustments).
 */

const PARTY_KINDS = new Set(['SUPPLIER', 'CUSTOMER']);
const MONEY_KINDS = new Set(['CASH', 'BANK']);

export async function createManualVoucher(tenantId: string, input: CreateVoucherInput, userId: string) {
  await ensureAccountsSetup(tenantId);
  await assertNotBeforeBooks(tenantId, input.date);

  const ids = [...new Set(input.lines.map((l) => l.ledgerId))];
  const ledgers = new Map(
    (
      await db
        .select({ id: accLedgers.id, name: accLedgers.name, kind: accLedgers.kind, isActive: accLedgers.isActive, nature: accGroups.nature })
        .from(accLedgers)
        .innerJoin(accGroups, eq(accGroups.id, accLedgers.groupId))
        .where(and(eq(accLedgers.tenantId, tenantId), inArray(accLedgers.id, ids), isNull(accLedgers.deletedAt)))
    ).map((l) => [l.id, l]),
  );
  for (const id of ids) {
    const l = ledgers.get(id);
    if (!l) throw new NotFoundError('Ledger');
    if (!l.isActive) throw new ConflictError(`Ledger "${l.name}" is inactive`);
  }

  const lines = input.lines.map((l) => ({ ...l, ledger: ledgers.get(l.ledgerId)! }));
  const isMoney = (l: (typeof lines)[number]) => MONEY_KINDS.has(l.ledger.kind);
  const isParty = (l: (typeof lines)[number]) => PARTY_KINDS.has(l.ledger.kind) || l.allocations.length > 0;

  switch (input.type) {
    case 'PAYMENT':
      if (!lines.some((l) => l.credit > 0 && isMoney(l))) throw new ConflictError('A payment must be paid from a cash or bank ledger (credit side)');
      break;
    case 'RECEIPT':
      if (!lines.some((l) => l.debit > 0 && isMoney(l))) throw new ConflictError('A receipt must go into a cash or bank ledger (debit side)');
      break;
    case 'CONTRA':
      if (!lines.every(isMoney)) throw new ConflictError('Contra is only between cash and bank ledgers');
      break;
    case 'JOURNAL':
      if (lines.some(isMoney)) throw new ConflictError('Cash and bank go through Payment, Receipt or Contra, not Journal');
      break;
    case 'DEBIT_NOTE':
      if (lines.some(isMoney)) throw new ConflictError('A debit note does not move cash or bank');
      if (!lines.some((l) => l.debit > 0 && isParty(l))) throw new ConflictError('A debit note must debit a party (usually the supplier)');
      break;
    case 'CREDIT_NOTE':
      if (lines.some(isMoney)) throw new ConflictError('A credit note does not move cash or bank');
      if (!lines.some((l) => l.credit > 0 && isParty(l))) throw new ConflictError('A credit note must credit a party (usually the customer)');
      break;
  }

  const party =
    lines.find((l) => PARTY_KINDS.has(l.ledger.kind)) ??
    lines.find((l) => l.allocations.length > 0) ??
    (input.type === 'PAYMENT' ? lines.find((l) => l.debit > 0 && !isMoney(l)) : undefined) ??
    (input.type === 'RECEIPT' ? lines.find((l) => l.credit > 0 && !isMoney(l)) : undefined);

  const allocations: AllocationRequest[] = lines.flatMap((l) =>
    l.allocations.map((a) => ({ ledgerId: l.ledgerId, side: l.debit > 0 ? ('DR' as const) : ('CR' as const), billVoucherId: a.billVoucherId, amount: a.amount })),
  );

  const voucher = await db.transaction(async (tx) => {
    const v = await createVoucher(tx, tenantId, {
      type: input.type,
      date: input.date,
      narration: input.narration,
      referenceNumber: input.referenceNumber,
      partyLedgerId: party?.ledgerId ?? null,
      lines: lines.map((l) => (l.debit > 0 ? dr(l.ledgerId, l.debit, l.narration) : cr(l.ledgerId, l.credit, l.narration))),
      createdBy: userId,
    });
    await saveAllocations(tx, tenantId, v.id, input.date, allocations);
    return v;
  });
  return voucher;
}

/**
 * Cancels a hand-entered voucher. Automatic ones are cancelled from their
 * source document (cancel the invoice / expense), never here.
 */
export async function cancelManualVoucher(tenantId: string, id: string, reason: string) {
  const v = await db.query.accVouchers.findFirst({ where: and(eq(accVouchers.id, id), eq(accVouchers.tenantId, tenantId)) });
  if (!v) throw new NotFoundError('Voucher');
  if (v.status !== 'POSTED') throw new ConflictError('Voucher is already cancelled');
  if (v.sourceType || !(ACC_MANUAL_VOUCHER_TYPES as readonly string[]).includes(v.voucherType)) {
    throw new ConflictError('This voucher was posted from another document. Cancel that document instead.');
  }
  if (await liveSettlementsOf(db, tenantId, v.id)) {
    throw new ConflictError('Payments or receipts are settled against this voucher. Cancel those first.');
  }
  await db.transaction(async (tx) => {
    await tx.execute(sql`select id from acc_vouchers where id = ${v.id} for update`);
    await cancelVoucher(tx, tenantId, v.id, reason);
  });
}
