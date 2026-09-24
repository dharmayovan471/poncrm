import { and, desc, eq, sql } from 'drizzle-orm';
import type { CreateQuotationRevisionInput } from '@pon/shared';
import { db, quotationItems, quotationRevisions, quotations } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { getSalesQuotationById } from './sales-quotation.service';
import { recalculateSalesTotals } from './sales-calc.service';
import { assertSalesLinesValid, assertSalesReferencesValid } from './sales-validation.service';
import type { DbLike } from './number-series.service';

const MONEY = 2;
const QTY = 4;

/**
 * Shape stored in `quotation_revisions.snapshot` — everything spec §2 lists
 * as needing to survive a revision: customer/division/contact, every line
 * field, terms, dates, notes. Attachments and negotiation info are covered
 * separately (attachments are already opportunity/lead-scoped and unaffected
 * by which quotation revision is current; negotiation info is the linked
 * `quotation_negotiations` row, referenced by `negotiationId` on the revision
 * that resulted from it, not duplicated into the snapshot itself).
 */
interface QuotationSnapshot {
  quotationDate: string;
  validUntil: string | null;
  customerId: string;
  divisionId: string | null;
  contactId: string | null;
  paymentTermId: string | null;
  orderDiscountPercent: string;
  shippingCharge: string;
  otherCharges: string;
  remarks: string | null;
  grandTotal: string;
  items: Array<{
    productId: string;
    description: string | null;
    quantity: string;
    uomId: string | null;
    unitRate: string;
    discountPercent: string;
    taxGroupId: string | null;
    taxPercent: string;
    lineTotal: string;
  }>;
}

function buildSnapshot(quotation: Awaited<ReturnType<typeof getSalesQuotationById>>): QuotationSnapshot {
  return {
    quotationDate: quotation.quotationDate,
    validUntil: quotation.validUntil,
    customerId: quotation.customerId,
    divisionId: quotation.divisionId,
    contactId: quotation.contactId,
    paymentTermId: quotation.paymentTermId,
    orderDiscountPercent: quotation.orderDiscountPercent,
    shippingCharge: quotation.shippingCharge,
    otherCharges: quotation.otherCharges,
    remarks: quotation.remarks,
    grandTotal: quotation.grandTotal,
    items: quotation.items.map((item) => ({
      productId: item.productId,
      description: item.description,
      quantity: item.quantity,
      uomId: item.uomId,
      unitRate: item.unitRate,
      discountPercent: item.discountPercent,
      taxGroupId: item.taxGroupId,
      taxPercent: item.taxPercent,
      lineTotal: item.lineTotal,
    })),
  };
}

export async function listQuotationRevisions(tenantId: string, quotationId: string) {
  await getSalesQuotationById(tenantId, quotationId);
  return db
    .select()
    .from(quotationRevisions)
    .where(and(eq(quotationRevisions.tenantId, tenantId), eq(quotationRevisions.quotationId, quotationId)))
    .orderBy(desc(quotationRevisions.revisionNumber));
}

export async function getQuotationRevision(tenantId: string, quotationId: string, revisionNumber: number) {
  const [row] = await db
    .select()
    .from(quotationRevisions)
    .where(
      and(
        eq(quotationRevisions.tenantId, tenantId),
        eq(quotationRevisions.quotationId, quotationId),
        eq(quotationRevisions.revisionNumber, revisionNumber),
      ),
    )
    .limit(1);
  if (!row) throw new NotFoundError(`Revision ${revisionNumber}`);
  return row;
}

/**
 * Ensures Rev 00 exists for a quotation that predates the revision feature,
 * or that has never been revised — the quotation's current state, snapshotted
 * as its own history rather than leaving a gap before Rev 01. Idempotent:
 * called before every new revision, a no-op once Rev 00 exists.
 */
async function ensureInitialRevision(tx: DbLike, tenantId: string, quotationId: string, createdBy: string) {
  const [existing] = await tx
    .select({ id: quotationRevisions.id })
    .from(quotationRevisions)
    .where(and(eq(quotationRevisions.quotationId, quotationId), eq(quotationRevisions.revisionNumber, 0)))
    .limit(1);
  if (existing) return;

  const quotation = await getSalesQuotationById(tenantId, quotationId, tx);
  await tx.insert(quotationRevisions).values({
    tenantId,
    quotationId,
    revisionNumber: 0,
    reason: 'Initial quotation',
    snapshot: buildSnapshot(quotation),
    grandTotal: quotation.grandTotal,
    status: 'SUPERSEDED', // superseded the instant the caller's new revision below becomes ACTIVE
    createdBy,
  });
}

/**
 * Cuts a new revision: the quotation's current state becomes Rev 00 (if this
 * is the first revision ever), the new state becomes the next revision number
 * and the ACTIVE one, and the live `quotations`/`quotationItems` rows are
 * updated to match — every other reader of those tables (list, detail,
 * convert-to-order, dashboards) sees "current" without needing to know
 * revisions exist. Nothing is ever deleted; the row that was ACTIVE flips to
 * SUPERSEDED, never overwritten in place (spec §2's core rule).
 */
export async function createQuotationRevision(
  tenantId: string,
  quotationId: string,
  input: CreateQuotationRevisionInput,
  createdBy: string,
  negotiationId?: string,
) {
  const existing = await getSalesQuotationById(tenantId, quotationId);
  if (existing.status === 'CONVERTED') {
    throw new ConflictError('This quotation has already been converted to a sale order and can no longer be revised');
  }
  if (existing.status === 'DRAFT') {
    throw new ConflictError('A draft quotation is still freely editable — revisions start once it has been sent');
  }

  await assertSalesReferencesValid(tenantId, { ...existing, ...input });
  await assertSalesLinesValid(tenantId, input.items);

  const totals = recalculateSalesTotals(
    input.items,
    input.orderDiscountPercent,
    input.shippingCharge,
    input.otherCharges,
    0,
    input.orderDiscountAmount,
  );

  return db.transaction(async (tx) => {
    // Locks the quotation row so two concurrent "create revision" calls
    // cannot both read the same max(revision_number) and collide — the same
    // discipline sale-order.service.ts's lockOrderForTransition established
    // after the duplicate-submit bug found earlier this session. The unique
    // index on (quotation_id, revision_number) is the backstop, not the
    // primary defense.
    await tx.select({ id: quotations.id }).from(quotations).where(eq(quotations.id, quotationId)).for('update');

    await ensureInitialRevision(tx, tenantId, quotationId, createdBy);

    const maxRevisionRows = await tx
      .select({ maxRevision: sql<number>`coalesce(max(${quotationRevisions.revisionNumber}), 0)` })
      .from(quotationRevisions)
      .where(eq(quotationRevisions.quotationId, quotationId));
    // A coalesced aggregate always returns exactly one row, even with zero matches.
    const nextRevisionNumber = (maxRevisionRows[0]?.maxRevision ?? 0) + 1;

    await tx
      .update(quotationRevisions)
      .set({ status: 'SUPERSEDED' })
      .where(and(eq(quotationRevisions.quotationId, quotationId), eq(quotationRevisions.status, 'ACTIVE')));

    // Apply the new state to the live rows — quotationItems replaced whole,
    // same delete-then-reinsert shape updateSalesQuotation already used; only
    // now every prior state is preserved in quotation_revisions first.
    await tx.delete(quotationItems).where(and(eq(quotationItems.quotationId, quotationId), eq(quotationItems.tenantId, tenantId)));
    await tx.insert(quotationItems).values(
      input.items.map((item, index) => ({
        tenantId,
        quotationId,
        lineNumber: index + 1,
        productId: item.productId,
        description: item.description,
        quantity: item.quantity.toFixed(QTY),
        uomId: item.uomId,
        unitRate: item.unitRate.toFixed(MONEY),
        discountPercent: (item.discountPercent ?? 0).toFixed(MONEY),
        discountAmount: totals.lines[index]!.discountAmount.toFixed(MONEY),
        taxGroupId: item.taxGroupId,
        taxPercent: (item.taxPercent ?? 0).toFixed(MONEY),
        taxAmount: totals.lines[index]!.taxAmount.toFixed(MONEY),
        lineTotal: totals.lines[index]!.lineTotal.toFixed(MONEY),
      })),
    );

    const [updatedQuotation] = await tx
      .update(quotations)
      .set({
        quotationDate: input.quotationDate,
        validUntil: input.validUntil || null,
        divisionId: input.divisionId,
        contactId: input.contactId,
        paymentTermId: input.paymentTermId,
        subtotal: totals.subtotal.toFixed(MONEY),
        orderDiscountPercent: input.orderDiscountPercent.toFixed(MONEY),
        orderDiscountAmount: totals.orderDiscountAmount.toFixed(MONEY),
        taxAmount: totals.taxAmount.toFixed(MONEY),
        shippingCharge: totals.shippingCharge.toFixed(MONEY),
        otherCharges: totals.otherCharges.toFixed(MONEY),
        roundOff: totals.roundOff.toFixed(MONEY),
        grandTotal: totals.grandTotal.toFixed(MONEY),
        remarks: input.remarks,
        updatedBy: createdBy,
        updatedAt: new Date(),
      })
      .where(and(eq(quotations.id, quotationId), eq(quotations.tenantId, tenantId)))
      .returning();
    if (!updatedQuotation) throw new Error('Failed to update quotation for revision');

    const refreshedQuotation = await getSalesQuotationById(tenantId, quotationId, tx);
    const [revision] = await tx
      .insert(quotationRevisions)
      .values({
        tenantId,
        quotationId,
        revisionNumber: nextRevisionNumber,
        reason: input.reason,
        snapshot: buildSnapshot(refreshedQuotation),
        grandTotal: totals.grandTotal.toFixed(MONEY),
        status: 'ACTIVE',
        negotiationId,
        createdBy,
      })
      .returning();
    if (!revision) throw new Error('Failed to record quotation revision');

    return revision;
  });
}

/** The quotation's currently-ACTIVE revision, or null if it has never been revised (still on its as-created state). */
export async function getActiveRevision(tenantId: string, quotationId: string) {
  const [row] = await db
    .select()
    .from(quotationRevisions)
    .where(and(eq(quotationRevisions.tenantId, tenantId), eq(quotationRevisions.quotationId, quotationId), eq(quotationRevisions.status, 'ACTIVE')))
    .limit(1);
  return row ?? null;
}

// ---------------------------------------------------------------------------
// Compare
// ---------------------------------------------------------------------------

export interface RevisionFieldChange {
  field: string;
  label: string;
  from: string | number | null;
  to: string | number | null;
}

export interface RevisionItemChange {
  changeType: 'ADDED' | 'REMOVED' | 'MODIFIED';
  productId: string;
  fields: RevisionFieldChange[];
}

export interface RevisionComparison {
  from: { revisionNumber: number; grandTotal: string };
  to: { revisionNumber: number; grandTotal: string };
  headerChanges: RevisionFieldChange[];
  itemChanges: RevisionItemChange[];
}

const HEADER_FIELD_LABELS: Record<string, string> = {
  quotationDate: 'Quotation Date',
  validUntil: 'Valid Until',
  divisionId: 'Division',
  contactId: 'Contact',
  paymentTermId: 'Payment Terms',
  orderDiscountPercent: 'Order Discount %',
  shippingCharge: 'Shipping Charge',
  otherCharges: 'Other Charges',
  remarks: 'Notes',
};

const ITEM_FIELD_LABELS: Record<string, string> = {
  quantity: 'Quantity',
  unitRate: 'Unit Price',
  discountPercent: 'Discount %',
  taxPercent: 'Tax %',
  description: 'Description',
};

/** Numeric-aware equality — "5" vs "5.00" is the same value, not a change. Spec §4: "Do not expose misleading differences caused only by formatting." */
function valuesDiffer(a: unknown, b: unknown): boolean {
  if (a === b) return false;
  if (a === null || b === null || a === undefined || b === undefined) return a != b; // eslint-disable-line eqeqeq -- intentional loose compare of null/undefined pair
  const numA = Number(a);
  const numB = Number(b);
  if (!Number.isNaN(numA) && !Number.isNaN(numB)) return numA !== numB;
  return a !== b;
}

/** Diffs two revision snapshots. Pure and synchronous — both snapshots are already loaded by the caller. */
export function diffQuotationRevisions(from: QuotationSnapshot, to: QuotationSnapshot): { headerChanges: RevisionFieldChange[]; itemChanges: RevisionItemChange[] } {
  const headerChanges: RevisionFieldChange[] = [];
  for (const field of Object.keys(HEADER_FIELD_LABELS) as Array<keyof QuotationSnapshot>) {
    const before = from[field] as string | number | null;
    const after = to[field] as string | number | null;
    if (valuesDiffer(before, after)) {
      headerChanges.push({ field: field as string, label: HEADER_FIELD_LABELS[field as string]!, from: before, to: after });
    }
  }

  const itemChanges: RevisionItemChange[] = [];
  const beforeByProduct = new Map(from.items.map((i) => [i.productId, i]));
  const afterByProduct = new Map(to.items.map((i) => [i.productId, i]));

  for (const [productId, beforeItem] of beforeByProduct) {
    const afterItem = afterByProduct.get(productId);
    if (!afterItem) {
      itemChanges.push({ changeType: 'REMOVED', productId, fields: [] });
      continue;
    }
    const fields: RevisionFieldChange[] = [];
    for (const field of Object.keys(ITEM_FIELD_LABELS) as Array<keyof typeof beforeItem>) {
      if (valuesDiffer(beforeItem[field], afterItem[field])) {
        fields.push({ field: field as string, label: ITEM_FIELD_LABELS[field as string]!, from: beforeItem[field] as string, to: afterItem[field] as string });
      }
    }
    if (fields.length) itemChanges.push({ changeType: 'MODIFIED', productId, fields });
  }
  for (const [productId] of afterByProduct) {
    if (!beforeByProduct.has(productId)) itemChanges.push({ changeType: 'ADDED', productId, fields: [] });
  }

  return { headerChanges, itemChanges };
}

export async function compareQuotationRevisions(tenantId: string, quotationId: string, fromNumber: number, toNumber: number): Promise<RevisionComparison> {
  const [fromRevision, toRevision] = await Promise.all([
    getQuotationRevision(tenantId, quotationId, fromNumber),
    getQuotationRevision(tenantId, quotationId, toNumber),
  ]);
  const { headerChanges, itemChanges } = diffQuotationRevisions(
    fromRevision.snapshot as QuotationSnapshot,
    toRevision.snapshot as QuotationSnapshot,
  );
  return {
    from: { revisionNumber: fromRevision.revisionNumber, grandTotal: fromRevision.grandTotal },
    to: { revisionNumber: toRevision.revisionNumber, grandTotal: toRevision.grandTotal },
    headerChanges,
    itemChanges,
  };
}
