import { and, asc, count, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import { PERMISSIONS, type ConfirmPickInput, type ConfirmPutawayInput, type PickTaskListQuery, type PutawayTaskListQuery } from '@pon/shared';
import { batches, binStock, bins, db, pickTasks, products, putawayTasks, racks, stockTransferItems, warehouses, zones } from '../db';
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/http';
import { hasPermission } from '../middleware/require-permission';
import type { DbLike } from './number-series.service';

/**
 * Writes the confirmed bin back onto the transfer's own line, so the
 * transfer carries a real bin trail (`sourceBinId`/`destinationBinId`)
 * without needing the create-time form to guess a bin before dispatch even
 * happens. A no-op for any other source document type, and for a line the
 * task can't be matched to (multiple lines of the same product on one
 * transfer would be ambiguous — left unset rather than guessed).
 */
async function recordTransferBin(
  tx: DbLike,
  tenantId: string,
  sourceDocType: string,
  sourceDocId: string,
  productId: string,
  field: 'sourceBinId' | 'destinationBinId',
  binId: string,
): Promise<void> {
  if (sourceDocType !== 'STOCK_TRANSFER') return;
  const matches = await tx
    .select({ id: stockTransferItems.id })
    .from(stockTransferItems)
    .where(
      and(
        eq(stockTransferItems.tenantId, tenantId),
        eq(stockTransferItems.stockTransferId, sourceDocId),
        eq(stockTransferItems.productId, productId),
      ),
    );
  if (matches.length !== 1) return;
  await tx
    .update(stockTransferItems)
    .set({ [field]: binId, updatedAt: new Date() })
    .where(eq(stockTransferItems.id, matches[0]!.id));
}

const QTY_SCALE = 4;

function toNum(value: string | null | undefined): number {
  return value === null || value === undefined ? 0 : Number(value);
}

/* ------------------------------------------------------------------ */
/* Bin suggestion — plain, deterministic functions, not a pluggable   */
/* strategy engine. Each documents the real data it works from and    */
/* the honest limits of that data.                                    */
/* ------------------------------------------------------------------ */

async function findAvailableBin(
  tx: DbLike,
  tenantId: string,
  warehouseId: string,
  binTypes: Array<'STORAGE' | 'PICKING' | 'BULK' | 'RECEIVING' | 'DISPATCH' | 'QUARANTINE' | 'RETURNS'>,
) {
  const [bin] = await tx
    .select({ id: bins.id })
    .from(bins)
    .innerJoin(racks, eq(racks.id, bins.rackId))
    .innerJoin(zones, eq(zones.id, racks.zoneId))
    .where(
      and(
        eq(bins.tenantId, tenantId),
        eq(zones.warehouseId, warehouseId),
        eq(bins.status, 'AVAILABLE'),
        inArray(bins.binType, binTypes),
        isNull(bins.deletedAt),
      ),
    )
    .orderBy(asc(bins.locationCode))
    .limit(1);
  return bin ?? null;
}

async function mostRecentBinForProduct(tx: DbLike, tenantId: string, warehouseId: string, productId: string) {
  const [putaway] = await tx
    .select({ binId: putawayTasks.actualBinId })
    .from(putawayTasks)
    .where(
      and(
        eq(putawayTasks.tenantId, tenantId),
        eq(putawayTasks.warehouseId, warehouseId),
        eq(putawayTasks.productId, productId),
        eq(putawayTasks.status, 'COMPLETED'),
      ),
    )
    .orderBy(desc(putawayTasks.completedAt))
    .limit(1);
  return putaway?.binId ?? null;
}

/** Suggests a putaway destination. QC-required products always route to Quarantine first, regardless of strategy. */
export async function suggestPutawayBin(
  tx: DbLike,
  tenantId: string,
  warehouseId: string,
  productId: string,
  qcRequired: boolean,
  strategy: string,
): Promise<{ binId: string | null; strategyUsed: string }> {
  if (qcRequired) {
    const bin = await findAvailableBin(tx, tenantId, warehouseId, ['QUARANTINE']);
    return { binId: bin?.id ?? null, strategyUsed: 'QC_QUARANTINE' };
  }

  if (strategy === 'MANUAL') return { binId: null, strategyUsed: 'MANUAL' };

  if (strategy === 'FIXED_BIN') {
    const recent = await mostRecentBinForProduct(tx, tenantId, warehouseId, productId);
    if (recent) return { binId: recent, strategyUsed: 'FIXED_BIN' };
    // No putaway history for this product yet — nothing "fixed" to fall back to.
  }

  // ZONE_BY_CATEGORY: no product-category-to-zone mapping exists yet, so this
  // narrows to STORAGE-type zones (the same target a real category match
  // would land in) rather than pretending to match a category that isn't
  // modelled anywhere.
  const bin = await findAvailableBin(tx, tenantId, warehouseId, ['STORAGE', 'BULK', 'RECEIVING']);
  return { binId: bin?.id ?? null, strategyUsed: strategy === 'ZONE_BY_CATEGORY' ? 'ZONE_BY_CATEGORY' : 'NEAREST_EMPTY' };
}

/** Suggests a pick source. FEFO selects the correct batch from `batches`; since batches aren't bin-scoped, the bin suggestion is a best-effort "where most of this product sits", not a batch-to-bin guarantee — documented rather than silently assumed. */
export async function suggestPickSource(
  tx: DbLike,
  tenantId: string,
  warehouseId: string,
  productId: string,
  strategy: string,
): Promise<{ binId: string | null; batchNumber: string | null; strategyUsed: string }> {
  const inWarehouse = await tx
    .select({ binId: binStock.binId, quantity: binStock.quantity })
    .from(binStock)
    .innerJoin(bins, eq(bins.id, binStock.binId))
    .innerJoin(racks, eq(racks.id, bins.rackId))
    .innerJoin(zones, eq(zones.id, racks.zoneId))
    .where(
      and(
        eq(binStock.tenantId, tenantId),
        eq(binStock.productId, productId),
        eq(zones.warehouseId, warehouseId),
        gt(binStock.quantity, '0'),
      ),
    );

  let batchNumber: string | null = null;
  if (strategy === 'FEFO') {
    const [earliestBatch] = await tx
      .select({ batchNumber: batches.batchNumber })
      .from(batches)
      .where(and(eq(batches.tenantId, tenantId), eq(batches.productId, productId), eq(batches.warehouseId, warehouseId), gt(batches.availableQuantity, '0')))
      .orderBy(asc(batches.expiryDate))
      .limit(1);
    batchNumber = earliestBatch?.batchNumber ?? null;
  }

  if (strategy === 'FIXED_BIN') {
    const recent = await mostRecentBinForProduct(tx, tenantId, warehouseId, productId);
    if (recent) return { binId: recent, batchNumber, strategyUsed: 'FIXED_BIN' };
  }

  if (inWarehouse.length === 0) return { binId: null, batchNumber, strategyUsed: strategy };

  // NEAREST_BIN and the FIFO/FEFO fallback both suggest the bin holding the
  // most of this product — for FIFO/FEFO that's a proxy for "fewest bins to
  // touch", since bin_stock doesn't carry a receipt timestamp to sort by.
  const best = [...inWarehouse].sort((a, b) => toNum(b.quantity) - toNum(a.quantity))[0]!;
  return { binId: best.binId, batchNumber, strategyUsed: strategy };
}

/* ------------------------------------------------------------------ */
/* Putaway tasks                                                      */
/* ------------------------------------------------------------------ */

export interface CreatePutawayTaskInput {
  tenantId: string;
  warehouseId: string;
  sourceDocType: string;
  sourceDocId: string;
  sourceDocNumber: string;
  productId: string;
  quantity: number;
  createdBy?: string;
}

/**
 * Creates a putaway task alongside the ledger movement it belongs to — call
 * this in the SAME transaction right after `applyStockMovement`, never
 * instead of it. Returns null when the warehouse has bin tracking disabled:
 * there is no bin structure to place the receipt into.
 */
export async function createPutawayTask(tx: DbLike, input: CreatePutawayTaskInput) {
  const warehouse = await tx.query.warehouses.findFirst({ where: eq(warehouses.id, input.warehouseId) });
  if (!warehouse?.binTrackingEnabled) return null;

  const product = await tx.query.products.findFirst({ where: eq(products.id, input.productId) });
  const qcRequired = product?.qcRequired ?? false;

  const { binId, strategyUsed } = await suggestPutawayBin(
    tx,
    input.tenantId,
    input.warehouseId,
    input.productId,
    qcRequired,
    warehouse.defaultPutawayStrategy,
  );

  const [task] = await tx
    .insert(putawayTasks)
    .values({
      tenantId: input.tenantId,
      warehouseId: input.warehouseId,
      sourceDocType: input.sourceDocType,
      sourceDocId: input.sourceDocId,
      sourceDocNumber: input.sourceDocNumber,
      productId: input.productId,
      quantity: input.quantity.toFixed(QTY_SCALE),
      suggestedBinId: binId,
      qcRequired,
      strategyUsed,
      createdBy: input.createdBy,
    })
    .returning();
  return task!;
}

export async function listPutawayTasks(tenantId: string, query: PutawayTaskListQuery) {
  const conditions = [eq(putawayTasks.tenantId, tenantId)];
  if (query.warehouseId) conditions.push(eq(putawayTasks.warehouseId, query.warehouseId));
  if (query.status) conditions.push(eq(putawayTasks.status, query.status));
  const where = and(...conditions);

  const sortColumn = { createdAt: putawayTasks.createdAt, status: putawayTasks.status }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: putawayTasks.id,
        warehouseId: putawayTasks.warehouseId,
        warehouseName: warehouses.name,
        sourceDocType: putawayTasks.sourceDocType,
        sourceDocNumber: putawayTasks.sourceDocNumber,
        productId: putawayTasks.productId,
        productName: products.productName,
        sku: products.sku,
        quantity: putawayTasks.quantity,
        suggestedBinId: putawayTasks.suggestedBinId,
        actualBinId: putawayTasks.actualBinId,
        qcRequired: putawayTasks.qcRequired,
        strategyUsed: putawayTasks.strategyUsed,
        status: putawayTasks.status,
        createdAt: putawayTasks.createdAt,
        completedAt: putawayTasks.completedAt,
      })
      .from(putawayTasks)
      .innerJoin(warehouses, eq(warehouses.id, putawayTasks.warehouseId))
      .innerJoin(products, eq(products.id, putawayTasks.productId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(putawayTasks).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

/** Confirms a putaway — updates `bin_stock` only. The ledger/balance were already posted when the task was created. */
export async function confirmPutawayTask(tenantId: string, id: string, input: ConfirmPutawayInput, userId: string) {
  return db.transaction(async (tx) => {
    const [task] = await tx
      .select()
      .from(putawayTasks)
      .where(and(eq(putawayTasks.id, id), eq(putawayTasks.tenantId, tenantId)))
      .for('update');
    if (!task) throw new NotFoundError('Putaway task');
    if (task.status === 'COMPLETED') throw new ConflictError('This putaway task has already been confirmed');

    const bin = await tx.query.bins.findFirst({ where: and(eq(bins.id, input.actualBinId), eq(bins.tenantId, tenantId)) });
    if (!bin) throw new NotFoundError('Bin');

    // Overriding the system's suggestion is a distinct, stronger right — the
    // decision only becomes knowable once the suggestion (loaded above) is on
    // hand, so it's checked here rather than in the route.
    if (task.suggestedBinId && task.suggestedBinId !== input.actualBinId && !hasPermission(PERMISSIONS.PUTAWAY_OVERRIDE_BIN)) {
      throw new ForbiddenError(PERMISSIONS.PUTAWAY_OVERRIDE_BIN);
    }

    const [existingStock] = await tx
      .select()
      .from(binStock)
      .where(and(eq(binStock.tenantId, tenantId), eq(binStock.binId, input.actualBinId), eq(binStock.productId, task.productId)))
      .for('update');

    const quantity = toNum(task.quantity);
    if (existingStock) {
      await tx
        .update(binStock)
        .set({ quantity: (toNum(existingStock.quantity) + quantity).toFixed(QTY_SCALE), updatedAt: new Date() })
        .where(eq(binStock.id, existingStock.id));
    } else {
      await tx.insert(binStock).values({
        tenantId,
        binId: input.actualBinId,
        productId: task.productId,
        quantity: quantity.toFixed(QTY_SCALE),
      });
    }

    await recordTransferBin(tx, tenantId, task.sourceDocType, task.sourceDocId, task.productId, 'destinationBinId', input.actualBinId);

    const [updated] = await tx
      .update(putawayTasks)
      .set({
        actualBinId: input.actualBinId,
        overrideReason: input.overrideReason,
        status: 'COMPLETED',
        completedBy: userId,
        completedAt: new Date(),
      })
      .where(eq(putawayTasks.id, id))
      .returning();
    return { before: task, after: updated! };
  });
}

/* ------------------------------------------------------------------ */
/* Pick tasks                                                         */
/* ------------------------------------------------------------------ */

export interface CreatePickTaskInput {
  tenantId: string;
  warehouseId: string;
  sourceDocType: string;
  sourceDocId: string;
  sourceDocNumber: string;
  productId: string;
  requestedQuantity: number;
  createdBy?: string;
}

/**
 * Creates a pick task. The stable, documented contract Sales/Production will
 * call once those modules exist — today the only real caller is Stock
 * Transfer dispatch. Returns null when the warehouse has bin tracking
 * disabled.
 */
export async function createPickTask(tx: DbLike, input: CreatePickTaskInput) {
  const warehouse = await tx.query.warehouses.findFirst({ where: eq(warehouses.id, input.warehouseId) });
  if (!warehouse?.binTrackingEnabled) return null;

  const { binId, batchNumber, strategyUsed } = await suggestPickSource(
    tx,
    input.tenantId,
    input.warehouseId,
    input.productId,
    warehouse.defaultPickingStrategy,
  );

  const [task] = await tx
    .insert(pickTasks)
    .values({
      tenantId: input.tenantId,
      warehouseId: input.warehouseId,
      sourceDocType: input.sourceDocType,
      sourceDocId: input.sourceDocId,
      sourceDocNumber: input.sourceDocNumber,
      productId: input.productId,
      requestedQuantity: input.requestedQuantity.toFixed(QTY_SCALE),
      suggestedBinId: binId,
      batchNumber,
      strategyUsed,
      createdBy: input.createdBy,
    })
    .returning();
  return task!;
}

export async function listPickTasks(tenantId: string, query: PickTaskListQuery) {
  const conditions = [eq(pickTasks.tenantId, tenantId)];
  if (query.warehouseId) conditions.push(eq(pickTasks.warehouseId, query.warehouseId));
  if (query.status) conditions.push(eq(pickTasks.status, query.status));
  const where = and(...conditions);

  const sortColumn = { createdAt: pickTasks.createdAt, status: pickTasks.status }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: pickTasks.id,
        warehouseId: pickTasks.warehouseId,
        warehouseName: warehouses.name,
        sourceDocType: pickTasks.sourceDocType,
        sourceDocNumber: pickTasks.sourceDocNumber,
        productId: pickTasks.productId,
        productName: products.productName,
        sku: products.sku,
        requestedQuantity: pickTasks.requestedQuantity,
        pickedQuantity: pickTasks.pickedQuantity,
        shortPicked: pickTasks.shortPicked,
        suggestedBinId: pickTasks.suggestedBinId,
        actualBinId: pickTasks.actualBinId,
        batchNumber: pickTasks.batchNumber,
        strategyUsed: pickTasks.strategyUsed,
        status: pickTasks.status,
        createdAt: pickTasks.createdAt,
        completedAt: pickTasks.completedAt,
      })
      .from(pickTasks)
      .innerJoin(warehouses, eq(warehouses.id, pickTasks.warehouseId))
      .innerJoin(products, eq(products.id, pickTasks.productId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(pickTasks).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

/** Confirms a pick — decrements `bin_stock` only; the actual on-hand reduction is a separate `applyStockMovement` call by the triggering document. */
export async function confirmPickTask(tenantId: string, id: string, input: ConfirmPickInput, userId: string) {
  return db.transaction(async (tx) => {
    const [task] = await tx
      .select()
      .from(pickTasks)
      .where(and(eq(pickTasks.id, id), eq(pickTasks.tenantId, tenantId)))
      .for('update');
    if (!task) throw new NotFoundError('Pick task');
    if (task.status === 'COMPLETED') throw new ConflictError('This pick task has already been confirmed');

    const actualBinId = input.actualBinId ?? task.suggestedBinId;
    if (actualBinId) {
      const [existingStock] = await tx
        .select()
        .from(binStock)
        .where(and(eq(binStock.tenantId, tenantId), eq(binStock.binId, actualBinId), eq(binStock.productId, task.productId)))
        .for('update');

      const available = toNum(existingStock?.quantity);
      if (input.pickedQuantity > available) {
        throw new ConflictError(`Only ${available} of this product is recorded in that bin`);
      }
      if (existingStock) {
        await tx
          .update(binStock)
          .set({ quantity: (available - input.pickedQuantity).toFixed(QTY_SCALE), updatedAt: new Date() })
          .where(eq(binStock.id, existingStock.id));
      }
    }

    const requested = toNum(task.requestedQuantity);
    const shortPicked = input.pickedQuantity < requested;
    if (shortPicked && !hasPermission(PERMISSIONS.PICK_SHORT_PICK_APPROVE)) {
      throw new ForbiddenError(PERMISSIONS.PICK_SHORT_PICK_APPROVE);
    }

    if (actualBinId) {
      await recordTransferBin(tx, tenantId, task.sourceDocType, task.sourceDocId, task.productId, 'sourceBinId', actualBinId);
    }

    const [updated] = await tx
      .update(pickTasks)
      .set({
        actualBinId,
        pickedQuantity: input.pickedQuantity.toFixed(QTY_SCALE),
        batchNumber: input.batchNumber ?? task.batchNumber,
        shortPicked,
        status: shortPicked ? 'PARTIAL' : 'COMPLETED',
        completedBy: userId,
        completedAt: new Date(),
      })
      .where(eq(pickTasks.id, id))
      .returning();
    return { before: task, after: updated! };
  });
}
