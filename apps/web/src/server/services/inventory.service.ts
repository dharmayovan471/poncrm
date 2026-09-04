import { and, asc, count, desc, eq, gte, ilike, isNull, lte, or, sql } from 'drizzle-orm';
import type { StockLedgerQuery, StockQuery, StockTxnType } from '@pon/shared';
import { db, products, stockBalances, stockLedger, warehouses } from '../db';
import { ConflictError } from '@/lib/http';
import type { DbLike } from './number-series.service';

/** Quantities and money are handled as strings end-to-end to keep them on Postgres `numeric`, never a JS float. */
const QTY_SCALE = 4;
const MONEY_SCALE = 2;

function toNum(value: string | null | undefined): number {
  return value === null || value === undefined ? 0 : Number(value);
}

export interface StockMovementInput {
  tenantId: string;
  productId: string;
  warehouseId: string;
  txnType: StockTxnType;
  txnDate: string;
  /** Units entering stock. Exactly one of inQuantity / outQuantity should be non-zero. */
  inQuantity?: number;
  outQuantity?: number;
  /** Cost per unit of the incoming units. Ignored for outward movements, which consume at the running average. */
  unitCost?: number;
  batchNumber?: string;
  serialNumber?: string;
  referenceType: string;
  referenceId?: string;
  referenceNumber?: string;
  createdBy?: string;
}

/**
 * The single entry point for mutating stock. Every inventory-affecting
 * document in the system routes through here.
 *
 * MUST be called inside a transaction (`tx`). It:
 *   1. takes a `SELECT ... FOR UPDATE` lock on the (product, warehouse)
 *      balance row — this serialises concurrent movements and is what
 *      prevents lost updates;
 *   2. recomputes the running weighted-average cost;
 *   3. appends ONE immutable `stock_ledger` row;
 *   4. upserts the materialised `stock_balances` row.
 *
 * Callers moving multiple products in one document must lock rows in a
 * consistent order (sorted by productId) — see `lockBalancesInOrder`.
 */
export async function applyStockMovement(tx: DbLike, input: StockMovementInput) {
  const inQty = input.inQuantity ?? 0;
  const outQty = input.outQuantity ?? 0;

  if (inQty < 0 || outQty < 0) throw new Error('Stock movement quantities cannot be negative');
  if (inQty === 0 && outQty === 0) throw new Error('Stock movement must move a non-zero quantity');

  // 1. Lock the balance row. FOR UPDATE blocks any concurrent transaction
  //    touching the same product+warehouse until this one commits.
  const locked = await tx
    .select()
    .from(stockBalances)
    .where(
      and(
        eq(stockBalances.tenantId, input.tenantId),
        eq(stockBalances.productId, input.productId),
        eq(stockBalances.warehouseId, input.warehouseId),
      ),
    )
    .for('update');

  const existing = locked[0];
  const openingQty = toNum(existing?.quantity);
  const openingAvgCost = toNum(existing?.avgUnitCost);

  const closingQty = openingQty + inQty - outQty;
  if (closingQty < 0) {
    throw new NegativeStockError(input.productId, input.warehouseId, openingQty, outQty);
  }

  // 2. Weighted average: only inbound units at a known cost move the average.
  //    Outbound units are consumed at the current average, leaving it unchanged.
  let closingAvgCost = openingAvgCost;
  if (inQty > 0) {
    const incomingCost = input.unitCost ?? 0;
    const totalValue = openingQty * openingAvgCost + inQty * incomingCost;
    const totalQty = openingQty + inQty;
    closingAvgCost = totalQty > 0 ? totalValue / totalQty : incomingCost;
  }
  // A stockout resets the average — there is no remaining inventory to average against.
  if (closingQty === 0) closingAvgCost = 0;

  const closingValue = closingQty * closingAvgCost;

  // 3. Append the immutable ledger row.
  const [ledgerRow] = await tx
    .insert(stockLedger)
    .values({
      tenantId: input.tenantId,
      productId: input.productId,
      warehouseId: input.warehouseId,
      txnType: input.txnType,
      txnDate: input.txnDate,
      batchNumber: input.batchNumber,
      serialNumber: input.serialNumber,
      openingQuantity: openingQty.toFixed(QTY_SCALE),
      inQuantity: inQty.toFixed(QTY_SCALE),
      outQuantity: outQty.toFixed(QTY_SCALE),
      balanceQuantity: closingQty.toFixed(QTY_SCALE),
      unitCost: (input.unitCost ?? openingAvgCost).toFixed(QTY_SCALE),
      balanceUnitCost: closingAvgCost.toFixed(QTY_SCALE),
      stockValue: closingValue.toFixed(MONEY_SCALE),
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      referenceNumber: input.referenceNumber,
      createdBy: input.createdBy,
    })
    .returning();

  // 4. Upsert the materialised balance.
  const now = new Date();
  if (existing) {
    await tx
      .update(stockBalances)
      .set({
        quantity: closingQty.toFixed(QTY_SCALE),
        avgUnitCost: closingAvgCost.toFixed(QTY_SCALE),
        stockValue: closingValue.toFixed(MONEY_SCALE),
        lastMovementAt: now,
        updatedAt: now,
      })
      .where(eq(stockBalances.id, existing.id));
  } else {
    await tx.insert(stockBalances).values({
      tenantId: input.tenantId,
      productId: input.productId,
      warehouseId: input.warehouseId,
      quantity: closingQty.toFixed(QTY_SCALE),
      avgUnitCost: closingAvgCost.toFixed(QTY_SCALE),
      stockValue: closingValue.toFixed(MONEY_SCALE),
      lastMovementAt: now,
      updatedAt: now,
    });
  }

  return { ledgerRow: ledgerRow!, openingQuantity: openingQty, balanceQuantity: closingQty, avgUnitCost: closingAvgCost };
}

export interface StockReservationInput {
  tenantId: string;
  productId: string;
  warehouseId: string;
  quantity: number;
  referenceType: string;
  referenceId?: string;
}

/**
 * Reserves stock against `stockBalances.reservedQuantity` — the column has
 * existed since the inventory engine was built, deliberately unwritten until
 * a document type needed it. A reservation is NOT a stock movement: on-hand
 * quantity is untouched, so this never touches `stock_ledger`, only the
 * materialised balance. Uses the same `SELECT ... FOR UPDATE` discipline as
 * `applyStockMovement` so a reservation and a concurrent movement against the
 * same (product, warehouse) can't race past each other.
 *
 * MUST be called inside a transaction (`tx`).
 */
export async function reserveStock(tx: DbLike, input: StockReservationInput) {
  if (input.quantity <= 0) throw new Error('Reservation quantity must be greater than 0');

  const locked = await tx
    .select()
    .from(stockBalances)
    .where(
      and(
        eq(stockBalances.tenantId, input.tenantId),
        eq(stockBalances.productId, input.productId),
        eq(stockBalances.warehouseId, input.warehouseId),
      ),
    )
    .for('update');

  const existing = locked[0];
  const onHand = toNum(existing?.quantity);
  const alreadyReserved = toNum(existing?.reservedQuantity);
  const available = onHand - alreadyReserved;

  if (input.quantity > available) {
    throw new NegativeStockError(input.productId, input.warehouseId, available, input.quantity);
  }
  if (!existing) {
    // Nothing has ever moved for this (product, warehouse) — available is 0, so
    // input.quantity > 0 already threw above. This branch is unreachable but
    // guards the type of `existing.id` below without a non-null assertion.
    throw new NegativeStockError(input.productId, input.warehouseId, 0, input.quantity);
  }

  const closingReserved = alreadyReserved + input.quantity;
  await tx
    .update(stockBalances)
    .set({ reservedQuantity: closingReserved.toFixed(QTY_SCALE), updatedAt: new Date() })
    .where(eq(stockBalances.id, existing.id));

  return { reservedQuantity: closingReserved };
}

/**
 * Releases a previously reserved quantity — cancellation, or the reservation
 * being converted into an actual issue (dispatch calls `applyStockMovement`
 * for the on-hand reduction, then this to drop the now-fulfilled hold).
 * Clamps at 0 rather than throwing on over-release: a caller racing a partial
 * fulfilment against a cancellation should never be able to drive this
 * negative, and the floor is the correct outcome either way.
 *
 * MUST be called inside a transaction (`tx`).
 */
export async function releaseReservedStock(tx: DbLike, input: StockReservationInput) {
  if (input.quantity <= 0) throw new Error('Release quantity must be greater than 0');

  const locked = await tx
    .select()
    .from(stockBalances)
    .where(
      and(
        eq(stockBalances.tenantId, input.tenantId),
        eq(stockBalances.productId, input.productId),
        eq(stockBalances.warehouseId, input.warehouseId),
      ),
    )
    .for('update');

  const existing = locked[0];
  if (!existing) return { reservedQuantity: 0 };

  const alreadyReserved = toNum(existing.reservedQuantity);
  const closingReserved = Math.max(0, alreadyReserved - input.quantity);
  await tx
    .update(stockBalances)
    .set({ reservedQuantity: closingReserved.toFixed(QTY_SCALE), updatedAt: new Date() })
    .where(eq(stockBalances.id, existing.id));

  return { reservedQuantity: closingReserved };
}

/**
 * Extends ConflictError so the guard surfaces as a 409 with its own message.
 * A plain Error would fall through to the generic 500 handler and tell the
 * user "something went wrong" instead of how much stock they actually have —
 * and running out is the single most common failure in this module.
 */
export class NegativeStockError extends ConflictError {
  constructor(productId: string, warehouseId: string, available: number, requested: number) {
    super(`Insufficient stock: ${requested} requested but only ${available} available`);
    this.name = 'NegativeStockError';
    this.productId = productId;
    this.warehouseId = warehouseId;
  }
  readonly productId: string;
  readonly warehouseId: string;
}

/**
 * Pre-locks every balance row a multi-line document will touch, in a
 * deterministic order (sorted by productId).
 *
 * Two concurrent GRNs covering products {A, B} would deadlock if one locked
 * A→B and the other B→A. Sorting means every transaction in the system
 * acquires the same locks in the same sequence, so they queue instead.
 * Rows that don't exist yet cannot be locked — they are created later by
 * applyStockMovement, whose INSERT is guarded by the unique index.
 */
export async function lockBalancesInOrder(
  tx: DbLike,
  tenantId: string,
  keys: Array<{ productId: string; warehouseId: string }>,
): Promise<void> {
  const unique = new Map(keys.map((k) => [`${k.productId}:${k.warehouseId}`, k]));
  const ordered = [...unique.values()].sort(
    (a, b) => a.productId.localeCompare(b.productId) || a.warehouseId.localeCompare(b.warehouseId),
  );

  for (const key of ordered) {
    await tx
      .select({ id: stockBalances.id })
      .from(stockBalances)
      .where(
        and(
          eq(stockBalances.tenantId, tenantId),
          eq(stockBalances.productId, key.productId),
          eq(stockBalances.warehouseId, key.warehouseId),
        ),
      )
      .for('update');
  }
}

/** Current stock on hand, joined to product/warehouse for display. */
export async function listStock(tenantId: string, query: StockQuery) {
  const conditions = [eq(stockBalances.tenantId, tenantId), isNull(products.deletedAt)];
  if (query.productId) conditions.push(eq(stockBalances.productId, query.productId));
  if (query.warehouseId) conditions.push(eq(stockBalances.warehouseId, query.warehouseId));
  if (query.search) {
    conditions.push(
      or(ilike(products.productName, `%${query.search}%`), ilike(products.sku, `%${query.search}%`))!,
    );
  }
  if (query.lowStockOnly) {
    conditions.push(sql`${stockBalances.quantity} <= ${products.reorderLevel}`);
  }
  const where = and(...conditions);

  const sortColumn = {
    productName: products.productName,
    quantity: stockBalances.quantity,
    stockValue: stockBalances.stockValue,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const base = db
    .select({
      id: stockBalances.id,
      productId: stockBalances.productId,
      productName: products.productName,
      sku: products.sku,
      reorderLevel: products.reorderLevel,
      warehouseId: stockBalances.warehouseId,
      warehouseName: warehouses.name,
      quantity: stockBalances.quantity,
      reservedQuantity: stockBalances.reservedQuantity,
      inTransitQuantity: stockBalances.inTransitQuantity,
      avgUnitCost: stockBalances.avgUnitCost,
      stockValue: stockBalances.stockValue,
      lastMovementAt: stockBalances.lastMovementAt,
    })
    .from(stockBalances)
    .innerJoin(products, eq(products.id, stockBalances.productId))
    .innerJoin(warehouses, eq(warehouses.id, stockBalances.warehouseId))
    .where(where);

  const [items, totalRows] = await Promise.all([
    base.orderBy(orderBy).limit(query.pageSize).offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(stockBalances)
      .innerJoin(products, eq(products.id, stockBalances.productId))
      .where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

/** Read-only ledger history. There is deliberately no update or delete counterpart. */
export async function listStockLedger(tenantId: string, query: StockLedgerQuery) {
  const conditions = [eq(stockLedger.tenantId, tenantId)];
  if (query.productId) conditions.push(eq(stockLedger.productId, query.productId));
  if (query.warehouseId) conditions.push(eq(stockLedger.warehouseId, query.warehouseId));
  if (query.dateFrom) conditions.push(gte(stockLedger.txnDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(stockLedger.txnDate, query.dateTo));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: stockLedger.id,
        txnDate: stockLedger.txnDate,
        txnType: stockLedger.txnType,
        productId: stockLedger.productId,
        productName: products.productName,
        sku: products.sku,
        warehouseId: stockLedger.warehouseId,
        warehouseName: warehouses.name,
        batchNumber: stockLedger.batchNumber,
        serialNumber: stockLedger.serialNumber,
        openingQuantity: stockLedger.openingQuantity,
        inQuantity: stockLedger.inQuantity,
        outQuantity: stockLedger.outQuantity,
        balanceQuantity: stockLedger.balanceQuantity,
        unitCost: stockLedger.unitCost,
        balanceUnitCost: stockLedger.balanceUnitCost,
        stockValue: stockLedger.stockValue,
        referenceType: stockLedger.referenceType,
        referenceNumber: stockLedger.referenceNumber,
        createdAt: stockLedger.createdAt,
      })
      .from(stockLedger)
      .innerJoin(products, eq(products.id, stockLedger.productId))
      .innerJoin(warehouses, eq(warehouses.id, stockLedger.warehouseId))
      .where(where)
      .orderBy(desc(stockLedger.createdAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(stockLedger).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}
