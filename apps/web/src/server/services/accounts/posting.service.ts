import { and, desc, eq, isNull, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { ACC_VOUCHER_PREFIXES, type AccSourceType, type AccVoucherType } from '@pon/shared';
import {
  accLedgers,
  accPostingIssues,
  accVoucherLines,
  accVouchers,
  currencies,
  db,
  exchangeRates,
  tenants,
} from '../../db';
import type { DbLike } from '../number-series.service';
import { ConflictError, HttpError, isUniqueViolation } from '@/lib/http';
import { nextAccNumber, syncPartyLedgers } from './setup.service';

export const round2 = (n: number) => Math.round(n * 100) / 100;

export interface VoucherLineInput {
  ledgerId: string;
  /** Signed: positive debits the ledger, negative credits it. */
  amount: number;
  narration?: string;
}

export interface VoucherInput {
  type: AccVoucherType;
  date: string;
  narration?: string;
  referenceNumber?: string | null;
  partyLedgerId?: string | null;
  lines: VoucherLineInput[];
  source?: { type: AccSourceType; id: string; number?: string | null };
  createdBy?: string | null;
}

/** Positive amount = debit. */
export const dr = (ledgerId: string, amount: number, narration?: string): VoucherLineInput => ({ ledgerId, amount, narration });
/** Positive amount = credit. */
export const cr = (ledgerId: string, amount: number, narration?: string): VoucherLineInput => ({ ledgerId, amount: -amount, narration });

/**
 * Writes one balanced voucher. Zero lines are dropped; a voucher whose debits
 * and credits differ is refused, so the books can never go out of balance.
 */
export async function createVoucher(tx: DbLike, tenantId: string, input: VoucherInput) {
  const lines = input.lines
    .map((l) => ({ ...l, amount: round2(l.amount) }))
    .filter((l) => l.amount !== 0);

  const totalDr = round2(lines.filter((l) => l.amount > 0).reduce((s, l) => s + l.amount, 0));
  const totalCr = round2(lines.filter((l) => l.amount < 0).reduce((s, l) => s - l.amount, 0));
  if (lines.length < 2 || totalDr <= 0) throw new ConflictError('A voucher needs at least one debit and one credit');
  if (totalDr !== totalCr) throw new ConflictError(`Voucher does not balance: debit ${totalDr.toFixed(2)}, credit ${totalCr.toFixed(2)}`);

  const voucherNumber = await nextAccNumber(tx, tenantId, input.type, ACC_VOUCHER_PREFIXES[input.type]);
  const [voucher] = await tx
    .insert(accVouchers)
    .values({
      tenantId,
      voucherType: input.type,
      voucherNumber,
      voucherDate: input.date,
      narration: input.narration?.slice(0, 1000),
      referenceNumber: input.referenceNumber?.slice(0, 100) ?? null,
      partyLedgerId: input.partyLedgerId ?? null,
      amount: totalDr.toFixed(2),
      sourceType: input.source?.type,
      sourceId: input.source?.id,
      sourceNumber: input.source?.number?.slice(0, 60) ?? null,
      createdBy: input.createdBy ?? null,
    })
    .returning();

  await tx.insert(accVoucherLines).values(
    lines.map((l, i) => ({
      tenantId,
      voucherId: voucher!.id,
      lineNumber: i + 1,
      ledgerId: l.ledgerId,
      debit: (l.amount > 0 ? l.amount : 0).toFixed(2),
      credit: (l.amount < 0 ? -l.amount : 0).toFixed(2),
      narration: l.narration?.slice(0, 500),
    })),
  );
  return voucher!;
}

/** Cancelled vouchers stay for the audit trail but drop out of every report. */
export async function cancelVoucher(tx: DbLike, tenantId: string, voucherId: string, reason: string) {
  await tx
    .update(accVouchers)
    .set({ status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason.slice(0, 500), updatedAt: new Date() })
    .where(and(eq(accVouchers.id, voucherId), eq(accVouchers.tenantId, tenantId), eq(accVouchers.status, 'POSTED')));
}

export async function findSourceVoucher(conn: DbLike, tenantId: string, sourceType: AccSourceType, sourceId: string) {
  const [row] = await conn
    .select()
    .from(accVouchers)
    .where(
      and(
        eq(accVouchers.tenantId, tenantId),
        eq(accVouchers.sourceType, sourceType),
        eq(accVouchers.sourceId, sourceId),
        eq(accVouchers.status, 'POSTED'),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** The supplier's or customer's ledger, created on the spot if the party is new. */
export async function partyLedger(conn: DbLike, tenantId: string, kind: 'SUPPLIER' | 'CUSTOMER', partyId: string) {
  const find = async () =>
    (
      await conn
        .select({ id: accLedgers.id })
        .from(accLedgers)
        .where(and(eq(accLedgers.tenantId, tenantId), eq(accLedgers.kind, kind), eq(accLedgers.partyId, partyId), isNull(accLedgers.deletedAt)))
        .limit(1)
    )[0]?.id;
  let id = await find();
  if (!id) {
    await syncPartyLedgers(tenantId, conn);
    id = await find();
  }
  if (!id) throw new ConflictError(`No ledger for this ${kind.toLowerCase()}`);
  return id;
}

/** Multiplier from a document's currency to the tenant's base currency, from the Exchange Rates master. */
export async function rateToBase(conn: DbLike, tenantId: string, currencyCode: string | null | undefined, onDate: string) {
  const [tenant] = await conn.select({ currency: tenants.currency }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  const base = (tenant?.currency ?? 'INR').toUpperCase();
  const code = (currencyCode ?? base).toUpperCase();
  if (code === base) return 1;

  const fromCur = alias(currencies, 'from_cur');
  const toCur = alias(currencies, 'to_cur');
  const [row] = await conn
    .select({ rate: exchangeRates.rate })
    .from(exchangeRates)
    .innerJoin(fromCur, eq(fromCur.id, exchangeRates.fromCurrencyId))
    .innerJoin(toCur, eq(toCur.id, exchangeRates.toCurrencyId))
    .where(and(eq(exchangeRates.tenantId, tenantId), eq(fromCur.code, code), eq(toCur.code, base), lte(exchangeRates.effectiveDate, onDate)))
    .orderBy(desc(exchangeRates.effectiveDate))
    .limit(1);
  if (!row) {
    throw new ConflictError(`No ${code} to ${base} exchange rate on or before ${onDate}. Add it under Purchase → Currencies & Rates, then Re-post.`);
  }
  return Number(row.rate);
}

export function errorMessage(error: unknown): string {
  if (error instanceof HttpError) return error.publicMessage;
  if (error instanceof Error) return error.message.slice(0, 900);
  return 'Unknown error';
}

export async function recordIssue(
  tenantId: string,
  source: { type: AccSourceType; id: string; number?: string | null; date?: string | null },
  message: string,
) {
  await db
    .insert(accPostingIssues)
    .values({
      tenantId,
      sourceType: source.type,
      sourceId: source.id,
      sourceNumber: source.number ?? null,
      sourceDate: source.date ?? null,
      message: message.slice(0, 1000),
    })
    .onConflictDoUpdate({
      target: [accPostingIssues.tenantId, accPostingIssues.sourceType, accPostingIssues.sourceId],
      set: {
        message: message.slice(0, 1000),
        attempts: sql`${accPostingIssues.attempts} + 1`,
        lastAttemptAt: new Date(),
        resolvedAt: null,
        sourceNumber: source.number ?? null,
        sourceDate: source.date ?? null,
      },
    });
}

export async function resolveIssue(tenantId: string, sourceType: AccSourceType, sourceId: string) {
  await db
    .update(accPostingIssues)
    .set({ resolvedAt: new Date() })
    .where(
      and(
        eq(accPostingIssues.tenantId, tenantId),
        eq(accPostingIssues.sourceType, sourceType),
        eq(accPostingIssues.sourceId, sourceId),
        isNull(accPostingIssues.resolvedAt),
      ),
    );
}

/**
 * Posts one source document's voucher if it has none yet. Never throws: a
 * failure becomes an "unposted document" with the reason, and a duplicate
 * (two requests racing) is simply treated as already posted.
 */
export async function postOnce(
  tenantId: string,
  source: { type: AccSourceType; id: string; number?: string | null; date: string },
  build: (tx: DbLike) => Promise<VoucherInput | null>,
) {
  try {
    if (await findSourceVoucher(db, tenantId, source.type, source.id)) {
      await resolveIssue(tenantId, source.type, source.id);
      return;
    }
    await db.transaction(async (tx) => {
      const input = await build(tx);
      if (!input) return;
      await createVoucher(tx, tenantId, { ...input, source: { type: source.type, id: source.id, number: source.number } });
    });
    await resolveIssue(tenantId, source.type, source.id);
  } catch (error) {
    if (isUniqueViolation(error)) {
      await resolveIssue(tenantId, source.type, source.id).catch(() => undefined);
      return;
    }
    await recordIssue(tenantId, source, errorMessage(error)).catch((e) => console.error('[accounts] could not record issue', e));
  }
}

/** Cancels the voucher a source document posted, if any. */
export async function cancelForSource(tenantId: string, sourceType: AccSourceType, sourceId: string, reason: string) {
  const voucher = await findSourceVoucher(db, tenantId, sourceType, sourceId);
  if (voucher) await cancelVoucher(db, tenantId, voucher.id, reason);
  await resolveIssue(tenantId, sourceType, sourceId);
}
