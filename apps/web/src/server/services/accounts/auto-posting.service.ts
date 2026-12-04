import { and, asc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import {
  accLedgers,
  accPostingIssues,
  accSettings,
  customers,
  db,
  purchaseInvoiceItems,
  purchaseInvoicePayments,
  purchaseInvoices,
  purchaseReturnItems,
  purchaseReturns,
  salesInvoicePayments,
  salesInvoices,
  tenants,
} from '../../db';
import type { DbLike } from '../number-series.service';
import { ConflictError, NotFoundError } from '@/lib/http';
import { linkSourceSettlement } from './bill.service';
import { cancelForSource, cr, dr, partyLedger, postOnce, rateToBase, round2, type VoucherLineInput } from './posting.service';
import { ensureAccountsSetup, isAccountsEnabled, systemLedger } from './setup.service';

/*
 * Automatic posting from Purchase and Sales.
 *
 * Called by the existing routes AFTER their own work has committed, through
 * `runAccountingHook`, which swallows every error. Nothing here can make a
 * purchase invoice, payment, sales invoice or return fail to save: at worst
 * the document shows up under Accounts → Unposted Documents.
 */

const POSTED_PURCHASE_STATUSES = ['VERIFIED', 'PARTIALLY_PAID', 'PAID'];
const POSTED_SALES_STATUSES = ['ISSUED', 'PARTIALLY_PAID', 'PAID'];

/** Runs an accounting task for a tenant with Accounts enabled. Never throws. */
export async function runAccountingHook(tenantId: string, task: () => Promise<void>) {
  try {
    if (!(await isAccountsEnabled(tenantId))) return;
    await ensureAccountsSetup(tenantId);
    await task();
  } catch (error) {
    console.error('[accounts] auto-posting hook failed', error);
  }
}

async function booksStart(tenantId: string) {
  const s = await db.query.accSettings.findFirst({ where: eq(accSettings.tenantId, tenantId) });
  return s?.booksStartDate ?? '9999-12-31';
}

/** Cash payments hit the Cash ledger; everything else the default bank account. */
async function moneyLedger(conn: DbLike, tenantId: string, method: string) {
  if (method === 'CASH') return systemLedger(conn, tenantId, 'CASH');
  const settings = await conn.query.accSettings.findFirst({ where: eq(accSettings.tenantId, tenantId) });
  if (settings?.defaultBankLedgerId) return settings.defaultBankLedgerId;
  const [bank] = await conn
    .select({ id: accLedgers.id })
    .from(accLedgers)
    .where(and(eq(accLedgers.tenantId, tenantId), eq(accLedgers.kind, 'BANK'), eq(accLedgers.isActive, true), isNull(accLedgers.deletedAt)))
    .orderBy(asc(accLedgers.createdAt))
    .limit(1);
  if (!bank) {
    throw new ConflictError('No bank account in Accounts. Add one under Accounts → Ledgers (type Bank) or Settings, then Re-post.');
  }
  return bank.id;
}

/** Puts a sub-rupee gap (rounding drift) on Round Off; refuses anything bigger. */
async function absorbRounding(conn: DbLike, tenantId: string, lines: VoucherLineInput[]) {
  const gap = round2(lines.reduce((s, l) => s + round2(l.amount), 0));
  if (gap === 0) return lines;
  if (Math.abs(gap) > 1) throw new ConflictError(`Document totals do not add up (difference ${gap.toFixed(2)})`);
  return [...lines, { ledgerId: await systemLedger(conn, tenantId, 'ROUND_OFF'), amount: -gap }];
}

// --------------------------------------------------------------- purchase

export async function syncPurchaseInvoice(tenantId: string, invoiceId: string) {
  const inv = await db.query.purchaseInvoices.findFirst({
    where: and(eq(purchaseInvoices.id, invoiceId), eq(purchaseInvoices.tenantId, tenantId)),
  });
  if (!inv) return;
  const start = await booksStart(tenantId);

  if (inv.status === 'CANCELLED' || inv.deletedAt) {
    await cancelForSource(tenantId, 'PURCHASE_INVOICE', inv.id, `Purchase invoice ${inv.invoiceNumber} cancelled`);
  } else if (POSTED_PURCHASE_STATUSES.includes(inv.status) && inv.invoiceDate >= start) {
    await postOnce(tenantId, { type: 'PURCHASE_INVOICE', id: inv.id, number: inv.invoiceNumber, date: inv.invoiceDate }, async (tx) => {
      const k = await rateToBase(tx, tenantId, inv.currency, inv.invoiceDate);
      const n = (v: string | null) => round2(Number(v ?? 0) * k);
      const supplier = await partyLedger(tx, tenantId, 'SUPPLIER', inv.supplierId);
      const L = (key: string) => systemLedger(tx, tenantId, key);
      const lines = await absorbRounding(tx, tenantId, [
        dr(await L('PURCHASE'), n(inv.taxableAmount)),
        dr(await L('INPUT_CGST'), n(inv.cgstAmount)),
        dr(await L('INPUT_SGST'), n(inv.sgstAmount)),
        dr(await L('INPUT_IGST'), n(inv.igstAmount)),
        dr(await L('INPUT_CESS'), n(inv.cessAmount)),
        dr(await L('FREIGHT_INWARD'), n(inv.freightAmount)),
        dr(await L('PURCHASE_CHARGES'), n(inv.otherCharges)),
        dr(await L('ROUND_OFF'), n(inv.roundOff)),
        cr(supplier, n(inv.invoiceTotal)),
      ]);
      return {
        type: 'PURCHASE',
        date: inv.invoiceDate,
        narration: `Purchase invoice ${inv.invoiceNumber}${inv.currency !== 'INR' && k !== 1 ? ` (${inv.currency} @ ${k})` : ''}`,
        referenceNumber: inv.supplierInvoiceNumber,
        partyLedgerId: supplier,
        lines,
        createdBy: inv.verifiedById ?? inv.createdBy,
      };
    });
  }

  // Payments post on their own, even for an invoice dated before the books started.
  const payments = await db
    .select()
    .from(purchaseInvoicePayments)
    .where(and(eq(purchaseInvoicePayments.tenantId, tenantId), eq(purchaseInvoicePayments.purchaseInvoiceId, inv.id)));
  for (const p of payments) {
    if (p.paymentDate < start) continue;
    await postOnce(tenantId, { type: 'PURCHASE_PAYMENT', id: p.id, number: inv.invoiceNumber, date: p.paymentDate }, async (tx) => {
      const k = await rateToBase(tx, tenantId, inv.currency, p.paymentDate);
      const amount = round2(Number(p.amount) * k);
      const supplier = await partyLedger(tx, tenantId, 'SUPPLIER', inv.supplierId);
      const money = await moneyLedger(tx, tenantId, p.method);
      return {
        type: 'PAYMENT',
        date: p.paymentDate,
        narration: `Payment against ${inv.invoiceNumber} (${p.method.replace(/_/g, ' ')})${p.remarks ? ` - ${p.remarks}` : ''}`,
        referenceNumber: p.referenceNumber,
        partyLedgerId: supplier,
        lines: [dr(supplier, amount), cr(money, amount)],
        createdBy: p.createdBy,
      };
    });
    await linkSourceSettlement(tenantId, { type: 'PURCHASE_PAYMENT', id: p.id }, { type: 'PURCHASE_INVOICE', id: inv.id });
  }
}

/**
 * Debit Note for a posted Purchase Return — but only when the GRN it returns
 * against was already invoiced. Goods sent back before the bill came in need
 * no entry: the supplier simply bills the net quantity.
 */
export async function syncPurchaseReturn(tenantId: string, returnId: string) {
  const ret = await db.query.purchaseReturns.findFirst({
    where: and(eq(purchaseReturns.id, returnId), eq(purchaseReturns.tenantId, tenantId)),
  });
  if (!ret) return;
  if (ret.status === 'CANCELLED') {
    await cancelForSource(tenantId, 'PURCHASE_RETURN', ret.id, `Purchase return ${ret.returnNumber} cancelled`);
    return;
  }
  if (ret.status !== 'POSTED' || ret.returnDate < (await booksStart(tenantId))) return;

  const [inv] = await db
    .select()
    .from(purchaseInvoices)
    .where(
      and(
        eq(purchaseInvoices.tenantId, tenantId),
        eq(purchaseInvoices.grnId, ret.grnId),
        inArray(purchaseInvoices.status, POSTED_PURCHASE_STATUSES as Array<'VERIFIED'>),
        isNull(purchaseInvoices.deletedAt),
        lt(purchaseInvoices.createdAt, ret.createdAt),
      ),
    )
    .limit(1);
  if (!inv) return;

  await postOnce(tenantId, { type: 'PURCHASE_RETURN', id: ret.id, number: ret.returnNumber, date: ret.returnDate }, async (tx) => {
    const [items, invItems] = await Promise.all([
      tx.select().from(purchaseReturnItems).where(eq(purchaseReturnItems.purchaseReturnId, ret.id)),
      tx
        .select({ productId: purchaseInvoiceItems.productId, taxPercent: purchaseInvoiceItems.taxPercent })
        .from(purchaseInvoiceItems)
        .where(eq(purchaseInvoiceItems.purchaseInvoiceId, inv.id)),
    ]);
    const rateOf = new Map(invItems.map((i) => [i.productId, Number(i.taxPercent)]));
    const k = await rateToBase(tx, tenantId, inv.currency, ret.returnDate);
    const value = round2(items.reduce((s, i) => s + Number(i.lineValue), 0) * k);
    const tax = round2(items.reduce((s, i) => s + (Number(i.lineValue) * (rateOf.get(i.productId) ?? 0)) / 100, 0) * k);
    const inter = inv.isInterState === '1';
    const cgst = inter ? 0 : round2(tax / 2);

    const supplier = await partyLedger(tx, tenantId, 'SUPPLIER', ret.supplierId);
    const L = (key: string) => systemLedger(tx, tenantId, key);
    return {
      type: 'DEBIT_NOTE',
      date: ret.returnDate,
      narration: `Goods returned on ${ret.returnNumber} against invoice ${inv.invoiceNumber}`,
      referenceNumber: inv.supplierInvoiceNumber,
      partyLedgerId: supplier,
      lines: [
        dr(supplier, round2(value + tax)),
        cr(await L('PURCHASE_RETURN'), value),
        cr(await L('INPUT_IGST'), inter ? tax : 0),
        cr(await L('INPUT_CGST'), cgst),
        cr(await L('INPUT_SGST'), inter ? 0 : round2(tax - cgst)),
      ],
      createdBy: ret.postedBy ?? ret.createdBy,
    };
  });
  await linkSourceSettlement(tenantId, { type: 'PURCHASE_RETURN', id: ret.id }, { type: 'PURCHASE_INVOICE', id: inv.id });
}

// ------------------------------------------------------------------ sales

export async function syncSalesInvoice(tenantId: string, invoiceId: string) {
  const inv = await db.query.salesInvoices.findFirst({
    where: and(eq(salesInvoices.id, invoiceId), eq(salesInvoices.tenantId, tenantId)),
  });
  if (!inv) return;
  const start = await booksStart(tenantId);

  if (inv.status === 'CANCELLED' || inv.deletedAt) {
    // Receipts already taken stay on the customer's ledger as an advance.
    await cancelForSource(tenantId, 'SALES_INVOICE', inv.id, `Sales invoice ${inv.invoiceNumber} cancelled`);
  } else if (POSTED_SALES_STATUSES.includes(inv.status) && inv.invoiceDate >= start) {
    await postOnce(tenantId, { type: 'SALES_INVOICE', id: inv.id, number: inv.invoiceNumber, date: inv.invoiceDate }, async (tx) => {
      const [[tenant], [customer]] = await Promise.all([
        tx.select({ state: tenants.state }).from(tenants).where(eq(tenants.id, tenantId)).limit(1),
        tx.select({ state: customers.state }).from(customers).where(eq(customers.id, inv.customerId)).limit(1),
      ]);
      const ours = tenant?.state?.trim().toLowerCase();
      const theirs = customer?.state?.trim().toLowerCase();
      const inter = Boolean(ours && theirs && ours !== theirs);

      const n = (v: string | null) => round2(Number(v ?? 0));
      const tax = n(inv.taxAmount);
      const cgst = inter ? 0 : round2(tax / 2);
      const party = await partyLedger(tx, tenantId, 'CUSTOMER', inv.customerId);
      const L = (key: string) => systemLedger(tx, tenantId, key);
      const lines = await absorbRounding(tx, tenantId, [
        dr(party, n(inv.invoiceTotal)),
        dr(await L('DISCOUNT_ALLOWED'), n(inv.orderDiscountAmount)),
        cr(await L('SALES'), round2(n(inv.subtotal) - tax)),
        cr(await L('OUTPUT_IGST'), inter ? tax : 0),
        cr(await L('OUTPUT_CGST'), cgst),
        cr(await L('OUTPUT_SGST'), inter ? 0 : round2(tax - cgst)),
        cr(await L('SHIPPING_COLLECTED'), n(inv.shippingCharge)),
        cr(await L('SALES_CHARGES'), n(inv.otherCharges)),
        cr(await L('ROUND_OFF'), n(inv.roundOff)),
      ]);
      return {
        type: 'SALES',
        date: inv.invoiceDate,
        narration: `Sales invoice ${inv.invoiceNumber}`,
        partyLedgerId: party,
        lines,
        createdBy: inv.createdBy,
      };
    });
  }

  const receipts = await db
    .select()
    .from(salesInvoicePayments)
    .where(and(eq(salesInvoicePayments.tenantId, tenantId), eq(salesInvoicePayments.salesInvoiceId, inv.id)));
  for (const p of receipts) {
    if (p.paymentDate < start) continue;
    await postOnce(tenantId, { type: 'SALES_PAYMENT', id: p.id, number: inv.invoiceNumber, date: p.paymentDate }, async (tx) => {
      const amount = round2(Number(p.amount));
      const party = await partyLedger(tx, tenantId, 'CUSTOMER', inv.customerId);
      const money = await moneyLedger(tx, tenantId, p.method);
      return {
        type: 'RECEIPT',
        date: p.paymentDate,
        narration: `Receipt against ${inv.invoiceNumber} (${p.method.replace(/_/g, ' ')})${p.remarks ? ` - ${p.remarks}` : ''}`,
        referenceNumber: p.referenceNumber,
        partyLedgerId: party,
        lines: [dr(money, amount), cr(party, amount)],
        createdBy: p.createdBy,
      };
    });
    await linkSourceSettlement(tenantId, { type: 'SALES_PAYMENT', id: p.id }, { type: 'SALES_INVOICE', id: inv.id });
  }
}

// ------------------------------------------------------------- re-posting

/** Re-runs posting for one unposted document (after the accountant fixed the cause). */
export async function retryIssue(tenantId: string, issueId: string) {
  const issue = await db.query.accPostingIssues.findFirst({
    where: and(eq(accPostingIssues.id, issueId), eq(accPostingIssues.tenantId, tenantId)),
  });
  if (!issue) throw new NotFoundError('Unposted document');
  await ensureAccountsSetup(tenantId);
  await syncBySource(tenantId, issue.sourceType, issue.sourceId);
  return db.query.accPostingIssues.findFirst({ where: eq(accPostingIssues.id, issueId) });
}

async function syncBySource(tenantId: string, sourceType: string, sourceId: string) {
  switch (sourceType) {
    case 'PURCHASE_INVOICE':
      return syncPurchaseInvoice(tenantId, sourceId);
    case 'PURCHASE_PAYMENT': {
      const [p] = await db.select({ inv: purchaseInvoicePayments.purchaseInvoiceId }).from(purchaseInvoicePayments).where(eq(purchaseInvoicePayments.id, sourceId));
      return p ? syncPurchaseInvoice(tenantId, p.inv) : undefined;
    }
    case 'PURCHASE_RETURN':
      return syncPurchaseReturn(tenantId, sourceId);
    case 'SALES_INVOICE':
      return syncSalesInvoice(tenantId, sourceId);
    case 'SALES_PAYMENT': {
      const [p] = await db.select({ inv: salesInvoicePayments.salesInvoiceId }).from(salesInvoicePayments).where(eq(salesInvoicePayments.id, sourceId));
      return p ? syncSalesInvoice(tenantId, p.inv) : undefined;
    }
    default:
      return undefined;
  }
}

/**
 * Catches up every document dated on/after the books start date that has no
 * voucher yet — for when Accounts is switched on, or the start date is moved
 * back. Returns how many documents were looked at.
 */
export async function postPendingDocuments(tenantId: string) {
  const settings = await ensureAccountsSetup(tenantId);
  const start = settings.booksStartDate;
  const notPosted = (type: string, idCol: unknown) =>
    sql`not exists (select 1 from acc_vouchers v where v.tenant_id = ${tenantId} and v.source_type = ${type} and v.source_id = ${idCol} and v.status = 'POSTED')`;

  const [pInv, pPay, sInv, sPay, rets] = await Promise.all([
    db
      .select({ id: purchaseInvoices.id })
      .from(purchaseInvoices)
      .where(
        and(
          eq(purchaseInvoices.tenantId, tenantId),
          isNull(purchaseInvoices.deletedAt),
          inArray(purchaseInvoices.status, POSTED_PURCHASE_STATUSES as Array<'VERIFIED'>),
          gte(purchaseInvoices.invoiceDate, start),
          notPosted('PURCHASE_INVOICE', purchaseInvoices.id),
        ),
      )
      .limit(1000),
    db
      .selectDistinct({ id: purchaseInvoicePayments.purchaseInvoiceId })
      .from(purchaseInvoicePayments)
      .where(and(eq(purchaseInvoicePayments.tenantId, tenantId), gte(purchaseInvoicePayments.paymentDate, start), notPosted('PURCHASE_PAYMENT', purchaseInvoicePayments.id)))
      .limit(1000),
    db
      .select({ id: salesInvoices.id })
      .from(salesInvoices)
      .where(
        and(
          eq(salesInvoices.tenantId, tenantId),
          isNull(salesInvoices.deletedAt),
          inArray(salesInvoices.status, POSTED_SALES_STATUSES as Array<'ISSUED'>),
          gte(salesInvoices.invoiceDate, start),
          notPosted('SALES_INVOICE', salesInvoices.id),
        ),
      )
      .limit(1000),
    db
      .selectDistinct({ id: salesInvoicePayments.salesInvoiceId })
      .from(salesInvoicePayments)
      .where(and(eq(salesInvoicePayments.tenantId, tenantId), gte(salesInvoicePayments.paymentDate, start), notPosted('SALES_PAYMENT', salesInvoicePayments.id)))
      .limit(1000),
    db
      .select({ id: purchaseReturns.id })
      .from(purchaseReturns)
      .where(
        and(eq(purchaseReturns.tenantId, tenantId), eq(purchaseReturns.status, 'POSTED'), gte(purchaseReturns.returnDate, start), notPosted('PURCHASE_RETURN', purchaseReturns.id)),
      )
      .limit(1000),
  ]);

  const purchaseIds = new Set([...pInv, ...pPay].map((r) => r.id));
  const salesIds = new Set([...sInv, ...sPay].map((r) => r.id));
  for (const id of purchaseIds) await syncPurchaseInvoice(tenantId, id);
  for (const id of salesIds) await syncSalesInvoice(tenantId, id);
  for (const r of rets) await syncPurchaseReturn(tenantId, r.id);

  return { checked: purchaseIds.size + salesIds.size + rets.length };
}
