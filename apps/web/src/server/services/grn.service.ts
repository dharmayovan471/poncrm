import { and, asc, count, desc, eq, gte, ilike, isNull, lte, or, sql } from 'drizzle-orm';
import { PO_RECEIVABLE_STATUSES, type CreateGrnInput, type GrnListQuery } from '@pon/shared';
import {
  db,
  goodsReceiptNotes,
  grnItems,
  products,
  purchaseOrderItems,
  purchaseOrders,
  suppliers,
  warehouses,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { assertTrackingRequirements, getTrackingFlags, recordTrackingForReceipt } from './batch-serial.service';
import { applyStockMovement, lockBalancesInOrder } from './inventory.service';
import { allocateDocumentNumber } from './document-numbering.service';
import { assertWarehouseTypeAllowsTransaction } from './warehouse.service';
import { createPutawayTask } from './warehouse-ops.service';

function notDeleted() {
  return isNull(goodsReceiptNotes.deletedAt);
}

const MONEY = 2;
const QTY = 4;
const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Over-receipt policy. Configurable per tenant in a later phase; for now
 * receiving more than the PO ordered is rejected outright, per spec §12.
 */
const ALLOW_OVER_RECEIPT = false;

export async function listGrns(tenantId: string, query: GrnListQuery) {
  const conditions = [eq(goodsReceiptNotes.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(
      or(
        ilike(goodsReceiptNotes.grnNumber, `%${query.search}%`),
        ilike(goodsReceiptNotes.supplierInvoiceNumber, `%${query.search}%`),
        ilike(suppliers.supplierName, `%${query.search}%`),
      )!,
    );
  }
  if (query.status) conditions.push(eq(goodsReceiptNotes.status, query.status));
  if (query.purchaseOrderId) conditions.push(eq(goodsReceiptNotes.purchaseOrderId, query.purchaseOrderId));
  if (query.supplierId) conditions.push(eq(goodsReceiptNotes.supplierId, query.supplierId));
  if (query.warehouseId) conditions.push(eq(goodsReceiptNotes.warehouseId, query.warehouseId));
  if (query.dateFrom) conditions.push(gte(goodsReceiptNotes.grnDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(goodsReceiptNotes.grnDate, query.dateTo));
  const where = and(...conditions);

  const sortColumn = {
    grnNumber: goodsReceiptNotes.grnNumber,
    grnDate: goodsReceiptNotes.grnDate,
    status: goodsReceiptNotes.status,
    createdAt: goodsReceiptNotes.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: goodsReceiptNotes.id,
        grnNumber: goodsReceiptNotes.grnNumber,
        grnDate: goodsReceiptNotes.grnDate,
        supplierId: goodsReceiptNotes.supplierId,
        supplierName: suppliers.supplierName,
        purchaseOrderId: goodsReceiptNotes.purchaseOrderId,
        poNumber: purchaseOrders.poNumber,
        warehouseId: goodsReceiptNotes.warehouseId,
        warehouseName: warehouses.name,
        status: goodsReceiptNotes.status,
        totalReceivedQuantity: goodsReceiptNotes.totalReceivedQuantity,
        totalAcceptedQuantity: goodsReceiptNotes.totalAcceptedQuantity,
        totalValue: goodsReceiptNotes.totalValue,
        postedAt: goodsReceiptNotes.postedAt,
        createdAt: goodsReceiptNotes.createdAt,
      })
      .from(goodsReceiptNotes)
      .innerJoin(suppliers, eq(suppliers.id, goodsReceiptNotes.supplierId))
      .innerJoin(purchaseOrders, eq(purchaseOrders.id, goodsReceiptNotes.purchaseOrderId))
      .innerJoin(warehouses, eq(warehouses.id, goodsReceiptNotes.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(goodsReceiptNotes)
      .innerJoin(suppliers, eq(suppliers.id, goodsReceiptNotes.supplierId))
      .where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getGrnById(tenantId: string, id: string) {
  const grn = await db.query.goodsReceiptNotes.findFirst({
    where: and(eq(goodsReceiptNotes.id, id), eq(goodsReceiptNotes.tenantId, tenantId), notDeleted()),
  });
  if (!grn) throw new NotFoundError('Goods receipt note');

  const items = await db
    .select({
      id: grnItems.id,
      lineNumber: grnItems.lineNumber,
      purchaseOrderItemId: grnItems.purchaseOrderItemId,
      productId: grnItems.productId,
      productName: products.productName,
      sku: products.sku,
      receivedQuantity: grnItems.receivedQuantity,
      acceptedQuantity: grnItems.acceptedQuantity,
      rejectedQuantity: grnItems.rejectedQuantity,
      damagedQuantity: grnItems.damagedQuantity,
      unitRate: grnItems.unitRate,
      lineValue: grnItems.lineValue,
      batchNumber: grnItems.batchNumber,
      serialNumbers: grnItems.serialNumbers,
      manufacturingDate: grnItems.manufacturingDate,
      expiryDate: grnItems.expiryDate,
      remarks: grnItems.remarks,
    })
    .from(grnItems)
    .innerJoin(products, eq(products.id, grnItems.productId))
    .where(and(eq(grnItems.grnId, id), eq(grnItems.tenantId, tenantId)))
    .orderBy(asc(grnItems.lineNumber));

  return { ...grn, items };
}

/**
 * Creates AND posts a goods receipt in one atomic transaction (spec §12).
 *
 * Everything below either commits together or rolls back together — there
 * is no state in which stock has moved but the PO wasn't updated, or a GRN
 * exists without its ledger entries:
 *
 *   BEGIN
 *     validate PO is receivable and lines belong to it
 *     validate received <= pending (unless over-receipt is configured)
 *     lock every affected balance row, ordered by productId  ← no deadlocks
 *     allocate GRN number (rolls back with the tx, so no gaps)
 *     insert GRN header + items
 *     applyStockMovement() per accepted line  → immutable ledger + balance
 *     advance PO received quantities → recompute PO status
 *   COMMIT
 */
export async function createAndPostGrn(tenantId: string, input: CreateGrnInput, userId: string) {
  // Read-and-validate before opening the transaction keeps the lock window short.
  const order = await db.query.purchaseOrders.findFirst({
    where: and(
      eq(purchaseOrders.id, input.purchaseOrderId),
      eq(purchaseOrders.tenantId, tenantId),
      isNull(purchaseOrders.deletedAt),
    ),
  });
  if (!order) throw new NotFoundError('Purchase order');
  if (!(PO_RECEIVABLE_STATUSES as readonly string[]).includes(order.status)) {
    throw new ConflictError(
      `Goods can only be received against an approved purchase order (current status: ${order.status})`,
    );
  }

  // Fast-fail outside the transaction for a good error message and a short
  // lock window. NOT authoritative — the binding check runs against locked
  // rows inside the transaction below, because two concurrent receipts could
  // each pass this one.
  const previewLines = await db
    .select()
    .from(purchaseOrderItems)
    .where(and(eq(purchaseOrderItems.purchaseOrderId, order.id), eq(purchaseOrderItems.tenantId, tenantId)));
  const previewById = new Map(previewLines.map((line) => [line.id, line]));

  for (const item of input.items) {
    const poLine = previewById.get(item.purchaseOrderItemId);
    if (!poLine) throw new ConflictError('A received line does not belong to this purchase order');
    if (poLine.productId !== item.productId) {
      throw new ConflictError('A received line does not match the product ordered on that purchase order line');
    }
    const pending = Number(poLine.quantity) - Number(poLine.receivedQuantity);
    if (!ALLOW_OVER_RECEIPT && item.receivedQuantity > pending) {
      throw new ConflictError(
        `Cannot receive ${item.receivedQuantity} — only ${pending} remain outstanding on this purchase order line`,
      );
    }
  }

  // Batch / serial / expiry requirements come from the product's own tracking
  // flags, so they cannot be expressed in the request schema — checked here,
  // before the transaction, so a misconfigured receipt fails with a clear
  // message rather than part-way through posting.
  const trackedLines = input.items.map((item) => ({
    productId: item.productId,
    acceptedQuantity: item.acceptedQuantity,
    batchNumber: item.batchNumber,
    serialNumbers: item.serialNumbers,
    manufacturingDate: item.manufacturingDate,
    expiryDate: item.expiryDate,
    unitRate: item.unitRate,
  }));
  await assertTrackingRequirements(tenantId, trackedLines);
  const trackingFlags = await getTrackingFlags(tenantId, [...new Set(input.items.map((i) => i.productId))]);

  return db.transaction(async (tx) => {
    // Global lock order for this transaction: purchase order lines first
    // (ordered by id), then stock balances (ordered by productId). Every
    // caller acquires them in this same sequence, so concurrent posts queue
    // instead of deadlocking.
    const lockedLines = await tx
      .select()
      .from(purchaseOrderItems)
      .where(and(eq(purchaseOrderItems.purchaseOrderId, order.id), eq(purchaseOrderItems.tenantId, tenantId)))
      .orderBy(asc(purchaseOrderItems.id))
      .for('update');

    const poLineById = new Map(lockedLines.map((line) => [line.id, line]));

    // Authoritative re-validation against the locked values. A concurrent
    // receipt that committed between the preview and this lock is visible here.
    for (const item of input.items) {
      const poLine = poLineById.get(item.purchaseOrderItemId);
      if (!poLine) throw new ConflictError('A received line does not belong to this purchase order');
      if (poLine.productId !== item.productId) {
        throw new ConflictError('A received line does not match the product ordered on that purchase order line');
      }
      const pending = Number(poLine.quantity) - Number(poLine.receivedQuantity);
      if (!ALLOW_OVER_RECEIPT && item.receivedQuantity > pending) {
        throw new ConflictError(
          `Cannot receive ${item.receivedQuantity} — only ${pending} remain outstanding on this purchase order line`,
        );
      }
    }

    await lockBalancesInOrder(
      tx,
      tenantId,
      input.items.map((item) => ({ productId: item.productId, warehouseId: input.warehouseId })),
    );

    const targetWarehouse = await tx.query.warehouses.findFirst({ where: eq(warehouses.id, input.warehouseId) });
    if (!targetWarehouse) throw new NotFoundError('Warehouse');
    assertWarehouseTypeAllowsTransaction(targetWarehouse.warehouseType, 'PURCHASE_RECEIPT');

    const grnNumber = await allocateDocumentNumber(tx, tenantId, 'GRN');

    const totals = input.items.reduce(
      (acc, item) => ({
        received: acc.received + item.receivedQuantity,
        accepted: acc.accepted + item.acceptedQuantity,
        value: acc.value + round2(item.acceptedQuantity * item.unitRate),
      }),
      { received: 0, accepted: 0, value: 0 },
    );

    const [grn] = await tx
      .insert(goodsReceiptNotes)
      .values({
        tenantId,
        grnNumber,
        grnDate: input.grnDate,
        supplierId: order.supplierId,
        purchaseOrderId: order.id,
        warehouseId: input.warehouseId,
        grnTypeId: input.grnTypeId,
        receivedById: input.receivedById ?? userId,
        vehicleNumber: input.vehicleNumber,
        deliveryNoteNumber: input.deliveryNoteNumber,
        supplierInvoiceNumber: input.supplierInvoiceNumber,
        remarks: input.remarks,
        status: 'POSTED',
        postedAt: new Date(),
        postedBy: userId,
        totalReceivedQuantity: totals.received.toFixed(QTY),
        totalAcceptedQuantity: totals.accepted.toFixed(QTY),
        totalValue: totals.value.toFixed(MONEY),
        createdBy: userId,
      })
      .returning();

    if (!grn) throw new Error('Failed to create goods receipt note');

    await tx.insert(grnItems).values(
      input.items.map((item, index) => ({
        tenantId,
        grnId: grn.id,
        lineNumber: index + 1,
        purchaseOrderItemId: item.purchaseOrderItemId,
        productId: item.productId,
        receivedQuantity: item.receivedQuantity.toFixed(QTY),
        acceptedQuantity: item.acceptedQuantity.toFixed(QTY),
        rejectedQuantity: (item.rejectedQuantity ?? 0).toFixed(QTY),
        damagedQuantity: (item.damagedQuantity ?? 0).toFixed(QTY),
        unitRate: item.unitRate.toFixed(MONEY),
        lineValue: round2(item.acceptedQuantity * item.unitRate).toFixed(MONEY),
        batchNumber: item.batchNumber,
        serialNumbers: item.serialNumbers,
        manufacturingDate: item.manufacturingDate,
        expiryDate: item.expiryDate,
        remarks: item.remarks,
      })),
    );

    // Only ACCEPTED units enter stock. Rejected and damaged units are
    // recorded on the GRN for the supplier claim but never become inventory.
    for (const item of input.items) {
      if (item.acceptedQuantity <= 0) continue;
      await applyStockMovement(tx, {
        tenantId,
        productId: item.productId,
        warehouseId: input.warehouseId,
        txnType: 'PURCHASE_RECEIPT',
        txnDate: input.grnDate,
        inQuantity: item.acceptedQuantity,
        unitCost: item.unitRate,
        batchNumber: item.batchNumber,
        referenceType: 'GRN',
        referenceId: grn.id,
        referenceNumber: grnNumber,
        createdBy: userId,
      });

      // Additive to the movement above, never instead of it — a no-op when
      // the warehouse has bin tracking disabled.
      await createPutawayTask(tx, {
        tenantId,
        warehouseId: input.warehouseId,
        sourceDocType: 'GRN',
        sourceDocId: grn.id,
        sourceDocNumber: grnNumber,
        productId: item.productId,
        quantity: item.acceptedQuantity,
        createdBy: userId,
      });
    }

    // Batches and serial units land in the same transaction as the stock they
    // describe — a batch with no stock behind it would be worse than none.
    await recordTrackingForReceipt(
      tx,
      tenantId,
      {
        grnId: grn.id,
        supplierId: order.supplierId,
        warehouseId: input.warehouseId,
        receiptDate: input.grnDate,
        userId,
      },
      trackedLines,
      trackingFlags,
    );

    // Advance the PO's received quantities with a RELATIVE increment. Reading
    // the value into JS and writing back a computed total would be a
    // read-modify-write, and two concurrent receipts would lose one of the
    // updates — Postgres does the arithmetic here, under the row lock.
    for (const item of input.items) {
      const poLine = poLineById.get(item.purchaseOrderItemId)!;
      await tx
        .update(purchaseOrderItems)
        .set({
          receivedQuantity: sql`${purchaseOrderItems.receivedQuantity} + ${item.receivedQuantity.toFixed(QTY)}`,
          updatedAt: new Date(),
        })
        .where(and(eq(purchaseOrderItems.id, poLine.id), eq(purchaseOrderItems.tenantId, tenantId)));
    }

    // Re-read the post-increment values rather than trusting the pre-update
    // snapshot, so the derived status reflects what is actually stored.
    const allLines = await tx
      .select({ quantity: purchaseOrderItems.quantity, receivedQuantity: purchaseOrderItems.receivedQuantity })
      .from(purchaseOrderItems)
      .where(and(eq(purchaseOrderItems.purchaseOrderId, order.id), eq(purchaseOrderItems.tenantId, tenantId)));

    const fullyReceived = allLines.every((line) => Number(line.receivedQuantity) >= Number(line.quantity));
    const anyReceived = allLines.some((line) => Number(line.receivedQuantity) > 0);

    const [updatedOrder] = await tx
      .update(purchaseOrders)
      .set({
        status: fullyReceived ? 'FULLY_RECEIVED' : anyReceived ? 'PARTIALLY_RECEIVED' : order.status,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(and(eq(purchaseOrders.id, order.id), eq(purchaseOrders.tenantId, tenantId)))
      .returning();

    return { grn, purchaseOrder: updatedOrder! };
  });
}
