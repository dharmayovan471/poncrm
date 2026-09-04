import { and, count, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { db, productCategories, products, stockBalances, stockLedger, warehouses } from '../db';
import type { DashboardRange } from './purchase-dashboard.service';

const num = (value: unknown): number => (value === null || value === undefined ? 0 : Number(value));

/**
 * Headline figures for the Stock Dashboard (spec §14).
 *
 * Two figures the spec lists are deliberately absent:
 *  - "Reserved Stock": the column exists but no flow writes it yet (sales
 *    order reservation is a later phase), so it would always read zero and
 *    imply nothing is committed rather than that the feature is unbuilt.
 *  - "Expiring Products": expiry dates are captured on goods receipt but not
 *    yet carried onto stock, so there is no reliable per-batch expiry balance
 *    to count. It arrives with the batch/serial phase.
 *
 * "Negative stock" is included and should always be zero — applyStockMovement
 * refuses to drive a balance below zero, so a non-zero value here means that
 * invariant has been violated and is worth surfacing.
 */
export async function getStockSummary(tenantId: string, warehouseId?: string) {
  const balanceConditions = [eq(stockBalances.tenantId, tenantId)];
  if (warehouseId) balanceConditions.push(eq(stockBalances.warehouseId, warehouseId));
  const where = and(...balanceConditions);

  const [[valueRow], [productRow], [lowRow], [outRow], [negativeRow], [warehouseRow]] = await Promise.all([
    db
      .select({
        stockValue: sql<string>`coalesce(sum(${stockBalances.stockValue}), 0)`,
        quantity: sql<string>`coalesce(sum(${stockBalances.quantity}), 0)`,
      })
      .from(stockBalances)
      .where(where),
    db
      .select({ value: count() })
      .from(products)
      .where(and(eq(products.tenantId, tenantId), isNull(products.deletedAt), eq(products.isActive, true))),
    // At or below reorder level, but still holding something.
    db
      .select({ value: count() })
      .from(stockBalances)
      .innerJoin(products, eq(products.id, stockBalances.productId))
      .where(and(where, sql`${stockBalances.quantity} > 0 and ${stockBalances.quantity} <= ${products.reorderLevel}`)),
    db
      .select({ value: count() })
      .from(stockBalances)
      .where(and(where, sql`${stockBalances.quantity} = 0`)),
    db
      .select({ value: count() })
      .from(stockBalances)
      .where(and(where, sql`${stockBalances.quantity} < 0`)),
    db
      .select({ value: count() })
      .from(warehouses)
      .where(and(eq(warehouses.tenantId, tenantId), isNull(warehouses.deletedAt), eq(warehouses.isActive, true))),
  ]);

  return {
    totalStockValue: num(valueRow?.stockValue),
    totalQuantityOnHand: num(valueRow?.quantity),
    activeProducts: productRow?.value ?? 0,
    lowStockCount: lowRow?.value ?? 0,
    outOfStockCount: outRow?.value ?? 0,
    negativeStockCount: negativeRow?.value ?? 0,
    warehouseCount: warehouseRow?.value ?? 0,
  };
}

export async function getStockValueByWarehouse(tenantId: string) {
  const rows = await db
    .select({
      warehouseId: stockBalances.warehouseId,
      warehouseName: warehouses.name,
      value: sql<string>`coalesce(sum(${stockBalances.stockValue}), 0)`,
      quantity: sql<string>`coalesce(sum(${stockBalances.quantity}), 0)`,
    })
    .from(stockBalances)
    .innerJoin(warehouses, eq(warehouses.id, stockBalances.warehouseId))
    .where(eq(stockBalances.tenantId, tenantId))
    .groupBy(stockBalances.warehouseId, warehouses.name)
    .orderBy(desc(sql`sum(${stockBalances.stockValue})`));

  return rows.map((r) => ({ warehouseId: r.warehouseId, warehouseName: r.warehouseName, value: num(r.value), quantity: num(r.quantity) }));
}

export async function getStockValueByCategory(tenantId: string, limit = 10) {
  const rows = await db
    .select({
      categoryId: products.productCategoryId,
      categoryName: sql<string>`coalesce(${productCategories.name}, 'Uncategorised')`,
      value: sql<string>`coalesce(sum(${stockBalances.stockValue}), 0)`,
    })
    .from(stockBalances)
    .innerJoin(products, eq(products.id, stockBalances.productId))
    .leftJoin(productCategories, eq(productCategories.id, products.productCategoryId))
    .where(eq(stockBalances.tenantId, tenantId))
    .groupBy(products.productCategoryId, productCategories.name)
    .orderBy(desc(sql`sum(${stockBalances.stockValue})`))
    .limit(limit);

  return rows.map((r) => ({ categoryId: r.categoryId, categoryName: r.categoryName, value: num(r.value) }));
}

/** Movement in and out per month, straight off the ledger. */
export async function getStockMovementTrend(tenantId: string, range: DashboardRange) {
  const conditions = [eq(stockLedger.tenantId, tenantId)];
  if (range.dateFrom) conditions.push(gte(stockLedger.txnDate, range.dateFrom));
  if (range.dateTo) conditions.push(lte(stockLedger.txnDate, range.dateTo));
  if (range.warehouseId) conditions.push(eq(stockLedger.warehouseId, range.warehouseId));

  const rows = await db
    .select({
      month: sql<string>`to_char(${stockLedger.txnDate}, 'YYYY-MM')`,
      inQuantity: sql<string>`coalesce(sum(${stockLedger.inQuantity}), 0)`,
      outQuantity: sql<string>`coalesce(sum(${stockLedger.outQuantity}), 0)`,
    })
    .from(stockLedger)
    .where(and(...conditions))
    .groupBy(sql`to_char(${stockLedger.txnDate}, 'YYYY-MM')`)
    .orderBy(sql`to_char(${stockLedger.txnDate}, 'YYYY-MM')`);

  return rows.map((r) => ({ month: r.month, inQuantity: num(r.inQuantity), outQuantity: num(r.outQuantity) }));
}

/** Movement split by transaction type — shows what is actually driving stock. */
export async function getMovementByType(tenantId: string, range: DashboardRange) {
  const conditions = [eq(stockLedger.tenantId, tenantId)];
  if (range.dateFrom) conditions.push(gte(stockLedger.txnDate, range.dateFrom));
  if (range.dateTo) conditions.push(lte(stockLedger.txnDate, range.dateTo));

  const rows = await db
    .select({
      txnType: stockLedger.txnType,
      inQuantity: sql<string>`coalesce(sum(${stockLedger.inQuantity}), 0)`,
      outQuantity: sql<string>`coalesce(sum(${stockLedger.outQuantity}), 0)`,
      movements: count(),
    })
    .from(stockLedger)
    .where(and(...conditions))
    .groupBy(stockLedger.txnType);

  return rows.map((r) => ({
    txnType: r.txnType,
    inQuantity: num(r.inQuantity),
    outQuantity: num(r.outQuantity),
    movements: r.movements,
  }));
}

/**
 * Fast and slow movers by total quantity moved in the window.
 *
 * "Slow" here means *least movement among products that did move* — products
 * with no movement at all are dead stock, reported separately, because a
 * product absent from the ledger cannot appear in a ledger aggregate.
 */
export async function getMovementRanking(tenantId: string, range: DashboardRange, limit = 5) {
  const conditions = [eq(stockLedger.tenantId, tenantId)];
  if (range.dateFrom) conditions.push(gte(stockLedger.txnDate, range.dateFrom));
  if (range.dateTo) conditions.push(lte(stockLedger.txnDate, range.dateTo));

  const rows = await db
    .select({
      productId: stockLedger.productId,
      productName: products.productName,
      sku: products.sku,
      moved: sql<string>`coalesce(sum(${stockLedger.inQuantity} + ${stockLedger.outQuantity}), 0)`,
      movements: count(),
    })
    .from(stockLedger)
    .innerJoin(products, eq(products.id, stockLedger.productId))
    .where(and(...conditions))
    .groupBy(stockLedger.productId, products.productName, products.sku)
    .orderBy(desc(sql`sum(${stockLedger.inQuantity} + ${stockLedger.outQuantity})`));

  const mapped = rows.map((r) => ({
    productId: r.productId,
    productName: r.productName,
    sku: r.sku,
    moved: num(r.moved),
    movements: r.movements,
  }));

  return {
    fastMoving: mapped.slice(0, limit),
    slowMoving: [...mapped].reverse().slice(0, limit),
  };
}

/** Products at or below their reorder level — the reorder worklist. */
export async function getLowStockItems(tenantId: string, limit = 10) {
  const rows = await db
    .select({
      productId: stockBalances.productId,
      productName: products.productName,
      sku: products.sku,
      warehouseName: warehouses.name,
      quantity: stockBalances.quantity,
      reorderLevel: products.reorderLevel,
      reorderQuantity: products.reorderQuantity,
    })
    .from(stockBalances)
    .innerJoin(products, eq(products.id, stockBalances.productId))
    .innerJoin(warehouses, eq(warehouses.id, stockBalances.warehouseId))
    .where(and(eq(stockBalances.tenantId, tenantId), sql`${stockBalances.quantity} <= ${products.reorderLevel}`))
    .orderBy(sql`${stockBalances.quantity} - ${products.reorderLevel}`)
    .limit(limit);

  return rows.map((r) => ({
    productId: r.productId,
    productName: r.productName,
    sku: r.sku,
    warehouseName: r.warehouseName,
    quantity: num(r.quantity),
    reorderLevel: num(r.reorderLevel),
    reorderQuantity: num(r.reorderQuantity),
  }));
}