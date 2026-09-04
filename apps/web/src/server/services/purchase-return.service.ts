import { and, asc, count, desc, eq, gte, ilike, isNull, lte, or, sql } from 'drizzle-orm';
import type { CreatePurchaseReturnInput, PurchaseReturnListQuery } from '@pon/shared';
import {
  db,
  goodsReceiptNotes,
  grnItems,
  products,
  purchaseReturnItems,
  purchaseReturns,
  suppliers,
  warehouses,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { applyStockMovement, lockBalancesInOrder } from './inventory.service';
import { nextDocumentNumber } from './number-series.service';

function notDeleted() {
  return isNull(purchaseReturns.deletedAt);
}

const MONEY = 2;
const QTY = 4;
const round2 = (value: number) => Math.round(value * 100) / 100;

export async function listPurchaseReturns(tenantId: string, query: PurchaseReturnListQuery) {
  const conditions = [eq(purchaseReturns.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(
      or(ilike(purchaseReturns.returnNumber, `%${query.search}%`), ilike(suppliers.supplierName, `%${query.search}%`))!,
    );
  }
  if (query.status) conditions.push(eq(purchaseReturns.status, query.status));
  if (query.supplierId) conditions.push(eq(purchaseReturns.supplierId, query.supplierId));
  if (query.grnId) conditions.push(eq(purchaseReturns.grnId, query.grnId));
  if (query.warehouseId) conditions.push(eq(purchaseReturns.warehouseId, query.warehouseId));
  if (query.dateFrom) conditions.push(gte(purchaseReturns.returnDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(purchaseReturns.returnDate, query.dateTo));
  const where = and(...conditions);

  const sortColumn = {
    returnNumber: purchaseReturns.returnNumber,
    returnDate: purchaseReturns.returnDate,
    status: purchaseReturns.status,
    createdAt: purchaseReturns.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: purchaseReturns.id,
        returnNumber: purchaseReturns.returnNumber,
        returnDate: purchaseReturns.returnDate,
        supplierId: purchaseReturns.supplierId,
        supplierName: suppliers.supplierName,
        grnId: purchaseReturns.grnId,
        grnNumber: goodsReceiptNotes.grnNumber,
        warehouseId: purchaseReturns.warehouseId,
        warehouseName: warehouses.name,
        reason: purchaseReturns.reason,
        status: purchaseReturns.status,
        totalQuantity: purchaseReturns.totalQuantity,
        totalValue: purchaseReturns.totalValue,
        postedAt: purchaseReturns.postedAt,
        createdAt: purchaseReturns.createdAt,
      })
      .from(purchaseReturns)
      .innerJoin(suppliers, eq(suppliers.id, purchaseReturns.supplierId))
      .innerJoin(goodsReceiptNotes, eq(goodsReceiptNotes.id, purchaseReturns.grnId))
      .innerJoin(warehouses, eq(warehouses.id, purchaseReturns.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(purchaseReturns)
      .innerJoin(suppliers, eq(suppliers.id, purchaseReturns.supplierId))
      .where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getPurchaseReturnById(tenantId: string, id: string) {
  const row = await db.query.purchaseReturns.findFirst({
    where: and(eq(purchaseReturns.id, id), eq(purchaseReturns.tenantId, tenantId), notDeleted()),
  });
  if (!row) throw new NotFoundError('Purchase return');

  const items = await db
    .select({
      id: purchaseReturnItems.id,
      lineNumber: purchaseReturnItems.lineNumber,
      grnItemId: purchaseReturnItems.grnItemId,
      productId: purchaseReturnItems.productId,
      productName: products.productName,
      sku: products.sku,
      quantity: purchaseReturnItems.quantity,
      unitRate: purchaseReturnItems.unitRate,
      lineValue: purchaseReturnItems.lineValue,
      batchNumber: purchaseReturnItems.batchNumber,
      reason: purchaseReturnItems.reason,
      remarks: purchaseReturnItems.remarks,
    })
    .from(purchaseReturnItems)
    .innerJoin(products, eq(products.id, purchaseReturnItems.productId))
    .where(and(eq(purchaseReturnItems.purchaseReturnId, id), eq(purchaseReturnItems.tenantId, tenantId)))
    .orderBy(asc(purchaseReturnItems.lineNumber));

  return { ...row, items };
}

/** GRN lines with quantity still eligible to be returned — the starting point for a return. */
export async function getReturnableLines(tenantId: string, grnId: string) {
  const lines = await db
    .select({
      id: grnItems.id,
      productId: grnItems.productId,
      productName: products.productName,
      sku: products.sku,
      acceptedQuantity: grnItems.acceptedQuantity,
      returnedQuantity: grnItems.returnedQuantity,
      unitRate: grnItems.unitRate,
      batchNumber: grnItems.batchNumber,
    })
    .from(grnItems)
    .innerJoin(products, eq(products.id, grnItems.productId))
    .where(and(eq(grnItems.grnId, grnId), eq(grnItems.tenantId, tenantId)))
    .orderBy(asc(grnItems.lineNumber));

  // Only ACCEPTED units ever entered stock, so only those can be returned.
  return lines
    .map((line) => ({
      ...line,
      returnableQuantity: Number(line.acceptedQuantity) - Number(line.returnedQuantity),
    }))
    .filter((line) => line.returnableQuantity > 0);
}

/**
 * Creates AND posts a purchase return in one transaction — the outward mirror
 * of GRN posting.
 *
 *   BEGIN
 *     validate the GRN is posted and lines belong to it
 *     lock GRN lines, re-validate returnable quantity against locked values
 *     lock stock balances (same global order as GRN posting)
 *     allocate return number
 *     insert return + items
 *     applyStockMovement(outQuantity) per line  → immutable ledger + balance
 *     advance grn_items.returned_quantity (relative increment)
 *   COMMIT
 *
 * The original GRN is never edited — a return is a new, separate document
 * with its own reversing ledger entries.
 */
export async function createAndPostPurchaseReturn(tenantId: string, input: CreatePurchaseReturnInput, userId: string) {
  const grn = await db.query.goodsReceiptNotes.findFirst({
    where: and(
      eq(goodsReceiptNotes.id, input.grnId),
      eq(goodsReceiptNotes.tenantId, tenantId),
      isNull(goodsReceiptNotes.deletedAt),
    ),
  });
  if (!grn) throw new NotFoundError('Goods receipt note');
  if (grn.status !== 'POSTED') {
    throw new ConflictError(`Goods can only be returned against a posted receipt (current status: ${grn.status})`);
  }

  return db.transaction(async (tx) => {
    // Same global lock order as GRN posting: document lines first, then balances.
    const lockedLines = await tx
      .select()
      .from(grnItems)
      .where(and(eq(grnItems.grnId, grn.id), eq(grnItems.tenantId, tenantId)))
      .orderBy(asc(grnItems.id))
      .for('update');

    const lineById = new Map(lockedLines.map((line) => [line.id, line]));

    for (const item of input.items) {
      const grnLine = lineById.get(item.grnItemId);
      if (!grnLine) throw new ConflictError('A return line does not belong to this goods receipt');
      if (grnLine.productId !== item.productId) {
        throw new ConflictError('A return line does not match the product on that receipt line');
      }
      const returnable = Number(grnLine.acceptedQuantity) - Number(grnLine.returnedQuantity);
      if (item.quantity > returnable) {
        throw new ConflictError(
          `Cannot return ${item.quantity} — only ${returnable} of that receipt line remain returnable`,
        );
      }
    }

    await lockBalancesInOrder(
      tx,
      tenantId,
      input.items.map((item) => ({ productId: item.productId, warehouseId: grn.warehouseId })),
    );

    const returnNumber = await nextDocumentNumber(tx, tenantId, 'PURCHASE_RETURN');

    const totals = input.items.reduce(
      (acc, item) => ({
        quantity: acc.quantity + item.quantity,
        value: acc.value + round2(item.quantity * item.unitRate),
      }),
      { quantity: 0, value: 0 },
    );

    const [purchaseReturn] = await tx
      .insert(purchaseReturns)
      .values({
        tenantId,
        returnNumber,
        returnDate: input.returnDate,
        supplierId: grn.supplierId,
        grnId: grn.id,
        purchaseOrderId: grn.purchaseOrderId,
        warehouseId: grn.warehouseId,
        reason: input.reason,
        remarks: input.remarks,
        status: 'POSTED',
        postedAt: new Date(),
        postedBy: userId,
        totalQuantity: totals.quantity.toFixed(QTY),
        totalValue: totals.value.toFixed(MONEY),
        createdBy: userId,
      })
      .returning();

    if (!purchaseReturn) throw new Error('Failed to create purchase return');

    await tx.insert(purchaseReturnItems).values(
      input.items.map((item, index) => ({
        tenantId,
        purchaseReturnId: purchaseReturn.id,
        lineNumber: index + 1,
        grnItemId: item.grnItemId,
        productId: item.productId,
        quantity: item.quantity.toFixed(QTY),
        unitRate: item.unitRate.toFixed(MONEY),
        lineValue: round2(item.quantity * item.unitRate).toFixed(MONEY),
        batchNumber: item.batchNumber,
        reason: item.reason ?? input.reason,
        remarks: item.remarks,
      })),
    );

    // Stock OUT. applyStockMovement refuses to drive a balance negative, so a
    // return of goods already issued elsewhere fails here and rolls back.
    for (const item of input.items) {
      await applyStockMovement(tx, {
        tenantId,
        productId: item.productId,
        warehouseId: grn.warehouseId,
        txnType: 'PURCHASE_RETURN',
        txnDate: input.returnDate,
        outQuantity: item.quantity,
        batchNumber: item.batchNumber,
        referenceType: 'PURCHASE_RETURN',
        referenceId: purchaseReturn.id,
        referenceNumber: returnNumber,
        createdBy: userId,
      });
    }

    // Relative increment, for the same reason GRN posting uses one.
    for (const item of input.items) {
      await tx
        .update(grnItems)
        .set({ returnedQuantity: sql`${grnItems.returnedQuantity} + ${item.quantity.toFixed(QTY)}` })
        .where(and(eq(grnItems.id, item.grnItemId), eq(grnItems.tenantId, tenantId)));
    }

    return purchaseReturn;
  });
}
