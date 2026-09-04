import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AmendPurchaseOrderInput, PurchaseOrderItemInput } from '@pon/shared';
import {
  db,
  products,
  purchaseOrderAmendmentChanges,
  purchaseOrderAmendments,
  purchaseOrderItems,
  purchaseOrders,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { getPurchaseOrderById, recalculatePurchaseOrderTotals, requiredApprovalLevels } from './purchase-order.service';

const MONEY = 2;
const QTY = 4;

/** Only a committed order can be amended; a draft is simply edited. */
const AMENDABLE_STATUSES = ['APPROVED', 'PARTIALLY_RECEIVED'] as const;

type ChangeRow = {
  scope: 'HEADER' | 'ITEM';
  changeType: 'ADDED' | 'REMOVED' | 'MODIFIED';
  lineNumber: number | null;
  productName: string | null;
  fieldName: string;
  fieldLabel: string;
  oldValue: string | null;
  newValue: string | null;
};

const HEADER_FIELDS: { field: keyof AmendPurchaseOrderInput; label: string }[] = [
  { field: 'poDate', label: 'PO Date' },
  { field: 'supplierContact', label: 'Supplier Contact' },
  { field: 'billingAddress', label: 'Billing Address' },
  { field: 'shippingAddress', label: 'Shipping Address' },
  { field: 'warehouseId', label: 'Delivery Warehouse' },
  { field: 'buyerId', label: 'Buyer' },
  { field: 'paymentTerms', label: 'Payment Terms' },
  { field: 'deliveryTerms', label: 'Delivery Terms' },
  { field: 'expectedDeliveryDate', label: 'Expected Delivery' },
  { field: 'otherCharges', label: 'Other Charges' },
  { field: 'remarks', label: 'Remarks' },
];

const ITEM_FIELDS: { field: keyof PurchaseOrderItemInput; label: string }[] = [
  { field: 'quantity', label: 'Quantity' },
  { field: 'unitRate', label: 'Unit Rate' },
  { field: 'discountPercent', label: 'Discount %' },
  { field: 'taxPercent', label: 'Tax %' },
  { field: 'freight', label: 'Freight' },
  { field: 'description', label: 'Description' },
];

const str = (value: unknown): string | null =>
  value === null || value === undefined || value === '' ? null : String(value);

/** Compares as numbers when both sides look numeric, so "10.00" and 10 match. */
function sameValue(a: unknown, b: unknown): boolean {
  const left = str(a);
  const right = str(b);
  if (left === right) return true;
  if (left === null || right === null) return false;
  const ln = Number(left);
  const rn = Number(right);
  return !Number.isNaN(ln) && !Number.isNaN(rn) && ln === rn;
}

export async function listAmendments(tenantId: string, purchaseOrderId: string) {
  const amendments = await db
    .select()
    .from(purchaseOrderAmendments)
    .where(and(eq(purchaseOrderAmendments.tenantId, tenantId), eq(purchaseOrderAmendments.purchaseOrderId, purchaseOrderId)))
    .orderBy(asc(purchaseOrderAmendments.amendmentNumber));

  if (amendments.length === 0) return [];

  const changes = await db
    .select()
    .from(purchaseOrderAmendmentChanges)
    .where(
      and(
        eq(purchaseOrderAmendmentChanges.tenantId, tenantId),
        inArray(purchaseOrderAmendmentChanges.amendmentId, amendments.map((a) => a.id)),
      ),
    )
    .orderBy(asc(purchaseOrderAmendmentChanges.lineNumber));

  const byAmendment = new Map<string, typeof changes>();
  for (const change of changes) {
    const list = byAmendment.get(change.amendmentId) ?? [];
    list.push(change);
    byAmendment.set(change.amendmentId, list);
  }

  return amendments.map((amendment) => ({ ...amendment, changes: byAmendment.get(amendment.id) ?? [] }));
}

export async function getAmendmentById(tenantId: string, id: string) {
  const amendment = await db.query.purchaseOrderAmendments.findFirst({
    where: and(eq(purchaseOrderAmendments.id, id), eq(purchaseOrderAmendments.tenantId, tenantId)),
  });
  if (!amendment) throw new NotFoundError('Amendment');

  const changes = await db
    .select()
    .from(purchaseOrderAmendmentChanges)
    .where(and(eq(purchaseOrderAmendmentChanges.amendmentId, id), eq(purchaseOrderAmendmentChanges.tenantId, tenantId)));

  return { ...amendment, changes };
}

/**
 * Amends a committed purchase order, recording what changed and sending it
 * back for re-approval.
 *
 * Two rules carry the weight here:
 *
 * 1. A line's quantity can never fall below what has already been received.
 *    Otherwise the order would claim to owe less than the warehouse has
 *    physically taken in, and `pending` would go negative on the next GRN.
 * 2. Received quantities survive the line replacement. The lines are rewritten
 *    wholesale (matching how edit works), so receipts are re-attached per
 *    product rather than carried on line identity, which the client does not
 *    send.
 */
export async function amendPurchaseOrder(
  tenantId: string,
  id: string,
  input: AmendPurchaseOrderInput,
  amendedBy: string,
) {
  const existing = await getPurchaseOrderById(tenantId, id);
  if (!(AMENDABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(
      `Only an approved order can be amended (current status: ${existing.status}). A draft can be edited directly.`,
    );
  }

  const oldItems = existing.items;
  const newItems = input.items;

  // Names for every product on either side of the diff, resolved once and
  // scoped to the tenant. Denormalised into the change rows so the trail stays
  // readable if a product is renamed later.
  const productIds = [...new Set([...oldItems.map((i) => i.productId), ...(newItems ?? []).map((i) => i.productId)])];
  const productRows = productIds.length
    ? await db
        .select({ id: products.id, productName: products.productName })
        .from(products)
        .where(and(eq(products.tenantId, tenantId), inArray(products.id, productIds)))
    : [];
  const productNames = new Map(productRows.map((row) => [row.id, row.productName]));
  const nameOf = (productId: string) => productNames.get(productId) ?? null;

  // A received line is anchored: a posted GRN row points at it by id, and the
  // warehouse has physically taken the goods in. So the checks below are
  // per line position, not per product — the line has to survive as itself.
  if (newItems) {
    const maxLines = Math.max(oldItems.length, newItems.length);
    for (let index = 0; index < maxLines; index += 1) {
      const before = oldItems[index];
      const after = newItems[index];
      if (!before) continue;

      const received = Number(before.receivedQuantity);
      if (received <= 0) continue;

      const name = nameOf(before.productId) ?? 'this product';
      if (!after) {
        throw new ConflictError(
          `Cannot remove line ${index + 1} (${name}) — ${received} has already been received against it.`,
        );
      }
      if (after.productId !== before.productId) {
        throw new ConflictError(
          `Cannot change the product on line ${index + 1} — ${received} has already been received against ${name}.`,
        );
      }
      if (after.quantity < received) {
        throw new ConflictError(
          `Cannot reduce ${name} to ${after.quantity} — ${received} has already been received against this order.`,
        );
      }
    }
  }

  const totals = newItems
    ? recalculatePurchaseOrderTotals(newItems, input.otherCharges ?? Number(existing.otherCharges))
    : null;

  // ---- Build the readable diff ----
  const changes: ChangeRow[] = [];

  for (const { field, label } of HEADER_FIELDS) {
    const next = input[field];
    if (next === undefined) continue;
    const previous = (existing as Record<string, unknown>)[field];
    if (sameValue(previous, next)) continue;
    changes.push({
      scope: 'HEADER',
      changeType: 'MODIFIED',
      lineNumber: null,
      productName: null,
      fieldName: field,
      fieldLabel: label,
      oldValue: str(previous),
      newValue: str(next),
    });
  }

  if (newItems) {
    // Compare position by position — a purchase order line is identified by
    // where it sits on the printed order, which is what the supplier sees.
    const maxLines = Math.max(oldItems.length, newItems.length);
    for (let index = 0; index < maxLines; index += 1) {
      const before = oldItems[index];
      const after = newItems[index];
      const lineNumber = index + 1;

      if (!before && after) {
        changes.push({
          scope: 'ITEM', changeType: 'ADDED', lineNumber,
          productName: nameOf(after.productId),
          fieldName: 'line', fieldLabel: 'Line',
          oldValue: null, newValue: `${after.quantity} @ ${after.unitRate}`,
        });
        continue;
      }
      if (before && !after) {
        changes.push({
          scope: 'ITEM', changeType: 'REMOVED', lineNumber,
          productName: nameOf(before.productId),
          fieldName: 'line', fieldLabel: 'Line',
          oldValue: `${before.quantity} @ ${before.unitRate}`, newValue: null,
        });
        continue;
      }
      if (!before || !after) continue;

      if (before.productId !== after.productId) {
        changes.push({
          scope: 'ITEM', changeType: 'MODIFIED', lineNumber,
          productName: nameOf(before.productId),
          fieldName: 'productId', fieldLabel: 'Product',
          oldValue: nameOf(before.productId), newValue: nameOf(after.productId) ?? after.productId,
        });
      }

      for (const { field, label } of ITEM_FIELDS) {
        const previous = (before as Record<string, unknown>)[field];
        const next = (after as Record<string, unknown>)[field];
        if (sameValue(previous, next)) continue;
        changes.push({
          scope: 'ITEM', changeType: 'MODIFIED', lineNumber,
          productName: nameOf(before.productId),
          fieldName: field, fieldLabel: label,
          oldValue: str(previous), newValue: str(next),
        });
      }
    }
  }

  if (changes.length === 0) {
    throw new ConflictError('Nothing changed — an amendment must alter something on the order.');
  }

  return db.transaction(async (tx) => {
    const amendmentNumber = existing.amendmentNumber + 1;

    const [amendment] = await tx
      .insert(purchaseOrderAmendments)
      .values({
        tenantId,
        purchaseOrderId: id,
        amendmentNumber,
        reason: input.reason,
        snapshot: { order: { ...existing, items: undefined }, items: oldItems },
        grandTotalBefore: Number(existing.grandTotal).toFixed(MONEY),
        grandTotalAfter: (totals ? totals.grandTotal : Number(existing.grandTotal)).toFixed(MONEY),
        statusBefore: existing.status,
        amendedBy,
      })
      .returning();

    if (!amendment) throw new Error('Failed to record amendment');

    await tx.insert(purchaseOrderAmendmentChanges).values(
      changes.map((change) => ({ tenantId, amendmentId: amendment.id, ...change })),
    );

    if (newItems && totals) {
      // Lines are updated in place, never replaced. A posted GRN row points at
      // a purchase_order_items.id, so deleting and re-inserting would either
      // break that foreign key or orphan the receipt — and the received
      // quantity would have to be guessed back onto the new rows. Matching by
      // position keeps both the id and the receipt attached to their own line.
      const maxLines = Math.max(oldItems.length, newItems.length);

      for (let index = 0; index < maxLines; index += 1) {
        const before = oldItems[index];
        const after = newItems[index];
        const computed = totals.lines[index];

        if (after && computed) {
          const values = {
            lineNumber: index + 1,
            productId: after.productId,
            description: after.description ?? null,
            quantity: after.quantity.toFixed(QTY),
            uomId: after.uomId ?? null,
            unitRate: after.unitRate.toFixed(MONEY),
            discountPercent: (after.discountPercent ?? 0).toFixed(MONEY),
            discountAmount: computed.discountAmount.toFixed(MONEY),
            taxPercent: (after.taxPercent ?? 0).toFixed(MONEY),
            taxAmount: computed.taxAmount.toFixed(MONEY),
            freight: computed.freight.toFixed(MONEY),
            lineTotal: computed.lineTotal.toFixed(MONEY),
          };

          if (before) {
            // receivedQuantity is deliberately absent — it belongs to the
            // warehouse, not to the buyer amending the order.
            await tx
              .update(purchaseOrderItems)
              .set({ ...values, updatedAt: new Date() })
              .where(and(eq(purchaseOrderItems.id, before.id), eq(purchaseOrderItems.tenantId, tenantId)));
          } else {
            await tx.insert(purchaseOrderItems).values({ ...values, tenantId, purchaseOrderId: id });
          }
        } else if (before) {
          // Safe to drop: a line with receipts was refused above.
          await tx
            .delete(purchaseOrderItems)
            .where(and(eq(purchaseOrderItems.id, before.id), eq(purchaseOrderItems.tenantId, tenantId)));
        }
      }
    }

    const [updated] = await tx
      .update(purchaseOrders)
      .set({
        poDate: input.poDate,
        supplierContact: input.supplierContact,
        billingAddress: input.billingAddress,
        shippingAddress: input.shippingAddress,
        warehouseId: input.warehouseId,
        buyerId: input.buyerId,
        paymentTerms: input.paymentTerms,
        deliveryTerms: input.deliveryTerms,
        expectedDeliveryDate: input.expectedDeliveryDate,
        remarks: input.remarks,
        ...(totals
          ? {
              grossAmount: totals.grossAmount.toFixed(MONEY),
              discountAmount: totals.discountAmount.toFixed(MONEY),
              taxableAmount: totals.taxableAmount.toFixed(MONEY),
              taxAmount: totals.taxAmount.toFixed(MONEY),
              freightAmount: totals.freightAmount.toFixed(MONEY),
              otherCharges: totals.otherCharges.toFixed(MONEY),
              roundOff: totals.roundOff.toFixed(MONEY),
              grandTotal: totals.grandTotal.toFixed(MONEY),
              requiredApprovalLevels: requiredApprovalLevels(totals.grandTotal),
            }
          : {}),
        amendmentNumber,
        lastAmendedAt: new Date(),
        // The supplier agreed to different terms, so the sign-off no longer
        // covers what the order now says. Back to approval it goes.
        status: 'PENDING_APPROVAL',
        currentApprovalLevel: 0,
        approvedAt: null,
        updatedBy: amendedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated!, amendment, changeCount: changes.length };
  });
}
