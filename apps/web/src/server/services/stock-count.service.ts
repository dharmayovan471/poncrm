import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, sql } from 'drizzle-orm';
import type {
  CreateStockCountInput,
  DecideStockCountInput,
  RecordCountInput,
  StockCountListQuery,
} from '@pon/shared';
import {
  binStock,
  bins,
  db,
  products,
  racks,
  stockAdjustmentItems,
  stockAdjustments,
  stockBalances,
  stockCountItems,
  stockCounts,
  warehouses,
} from '../db';
import { PERMISSIONS } from '@pon/shared';
import { ConflictError, NotFoundError } from '@/lib/http';
import { nextDocumentNumber } from './number-series.service';
import { hasPermission } from '../middleware/require-permission';
import { getWarehouseScope } from './warehouse-scope.service';

function notDeleted() {
  return isNull(stockCounts.deletedAt);
}

const MONEY = 2;
const QTY = 4;
const round2 = (v: number) => Math.round(v * 100) / 100;
const round4 = (v: number) => Math.round(v * 10000) / 10000;

export async function listStockCounts(tenantId: string, query: StockCountListQuery) {
  const conditions = [eq(stockCounts.tenantId, tenantId), notDeleted()];
  if (query.search) conditions.push(ilike(stockCounts.countNumber, `%${query.search}%`));
  if (query.status) conditions.push(eq(stockCounts.status, query.status));
  if (query.warehouseId) conditions.push(eq(stockCounts.warehouseId, query.warehouseId));
  if (query.dateFrom) conditions.push(gte(stockCounts.countDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(stockCounts.countDate, query.dateTo));
  const scope = getWarehouseScope();
  if (!scope.unrestricted) conditions.push(inArray(stockCounts.warehouseId, scope.warehouseIds));
  const where = and(...conditions);

  const sortColumn = {
    countNumber: stockCounts.countNumber,
    countDate: stockCounts.countDate,
    status: stockCounts.status,
    createdAt: stockCounts.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: stockCounts.id,
        countNumber: stockCounts.countNumber,
        countDate: stockCounts.countDate,
        warehouseId: stockCounts.warehouseId,
        warehouseName: warehouses.name,
        status: stockCounts.status,
        totalLines: stockCounts.totalLines,
        countedLines: stockCounts.countedLines,
        varianceLines: stockCounts.varianceLines,
        varianceValue: stockCounts.varianceValue,
        frozenAt: stockCounts.frozenAt,
        adjustmentId: stockCounts.adjustmentId,
        createdAt: stockCounts.createdAt,
      })
      .from(stockCounts)
      .innerJoin(warehouses, eq(warehouses.id, stockCounts.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(stockCounts).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getStockCountById(tenantId: string, id: string) {
  const countDoc = await db.query.stockCounts.findFirst({
    where: and(eq(stockCounts.id, id), eq(stockCounts.tenantId, tenantId), notDeleted()),
  });
  if (!countDoc) throw new NotFoundError('Stock count');

  const scope = getWarehouseScope();
  if (!scope.unrestricted && !scope.warehouseIds.includes(countDoc.warehouseId)) throw new NotFoundError('Stock count');

  const [items, [warehouse]] = await Promise.all([
    db
      .select({
        id: stockCountItems.id,
        lineNumber: stockCountItems.lineNumber,
        productId: stockCountItems.productId,
        productName: products.productName,
        sku: products.sku,
        systemQuantity: stockCountItems.systemQuantity,
        countedQuantity: stockCountItems.countedQuantity,
        varianceQuantity: stockCountItems.varianceQuantity,
        unitCost: stockCountItems.unitCost,
        varianceValue: stockCountItems.varianceValue,
        batchNumber: stockCountItems.batchNumber,
        remarks: stockCountItems.remarks,
      })
      .from(stockCountItems)
      .innerJoin(products, eq(products.id, stockCountItems.productId))
      .where(and(eq(stockCountItems.stockCountId, id), eq(stockCountItems.tenantId, tenantId)))
      .orderBy(asc(stockCountItems.lineNumber)),
    db.select().from(warehouses).where(eq(warehouses.id, countDoc.warehouseId)).limit(1),
  ]);

  return { ...countDoc, items, warehouse: warehouse ?? null };
}

/**
 * Blind counting: withholds the system quantity from whoever is entering
 * counts until a line is submitted, so it can't bias what they write down.
 * A separate function rather than a flag on `getStockCountById` — that
 * function's output also feeds `recordCount`'s own variance math internally,
 * which must always see the real figures regardless of who is counting.
 * Only the counter-facing API route calls this.
 */
export function maskForBlindCount(countDoc: Awaited<ReturnType<typeof getStockCountById>>) {
  const shouldMask = countDoc.blindCount && !hasPermission(PERMISSIONS.STOCK_COUNT_APPROVE);
  if (!shouldMask) return countDoc;
  return {
    ...countDoc,
    items: countDoc.items.map((item) => ({
      ...item,
      systemQuantity: item.countedQuantity === null ? null : item.systemQuantity,
    })),
  };
}

/**
 * Creates the count sheet and freezes the system quantities onto it.
 *
 * The snapshot is the whole point: the counter is being asked to explain a
 * difference against a specific number, so that number has to be pinned at a
 * known moment. Re-reading the balance at approval time would let stock that
 * moved mid-count silently rewrite the variance.
 */
export async function createStockCount(tenantId: string, input: CreateStockCountInput, createdBy: string) {
  // Unit cost is never bin-scoped — carried from the warehouse balance
  // regardless of how the count itself is scoped below.
  const costByProduct = new Map(
    (
      await db
        .select({ productId: stockBalances.productId, avgUnitCost: stockBalances.avgUnitCost })
        .from(stockBalances)
        .where(and(eq(stockBalances.tenantId, tenantId), eq(stockBalances.warehouseId, input.warehouseId)))
    ).map((row) => [row.productId, row.avgUnitCost]),
  );

  let balances: Array<{ productId: string; quantity: string; avgUnitCost: string }>;

  if (input.binId) {
    // A bin-scoped count compares against what that bin holds, not the
    // whole warehouse — the counter is only physically walking that bin.
    const binRows = await db
      .select({ productId: binStock.productId, quantity: binStock.quantity })
      .from(binStock)
      .innerJoin(products, eq(products.id, binStock.productId))
      .where(
        and(
          eq(binStock.tenantId, tenantId),
          eq(binStock.binId, input.binId),
          input.productIds?.length ? inArray(binStock.productId, input.productIds) : undefined,
          isNull(products.deletedAt),
        ),
      );
    balances = binRows.map((row) => ({ productId: row.productId, quantity: row.quantity, avgUnitCost: costByProduct.get(row.productId) ?? '0' }));
  } else if (input.zoneId) {
    // A zone-scoped count sums every bin in that zone per product — the
    // counter walks the whole zone, so the frozen figure has to match that.
    const zoneRows = await db
      .select({ productId: binStock.productId, quantity: sql<string>`sum(${binStock.quantity})` })
      .from(binStock)
      .innerJoin(bins, eq(bins.id, binStock.binId))
      .innerJoin(racks, eq(racks.id, bins.rackId))
      .innerJoin(products, eq(products.id, binStock.productId))
      .where(
        and(
          eq(binStock.tenantId, tenantId),
          eq(racks.zoneId, input.zoneId),
          input.productIds?.length ? inArray(binStock.productId, input.productIds) : undefined,
          isNull(products.deletedAt),
        ),
      )
      .groupBy(binStock.productId);
    balances = zoneRows.map((row) => ({ productId: row.productId, quantity: row.quantity, avgUnitCost: costByProduct.get(row.productId) ?? '0' }));
  } else {
    // Everything currently held in the warehouse, unless a subset was named.
    const balanceConditions = [eq(stockBalances.tenantId, tenantId), eq(stockBalances.warehouseId, input.warehouseId)];
    if (input.productIds?.length) balanceConditions.push(inArray(stockBalances.productId, input.productIds));

    balances = await db
      .select({ productId: stockBalances.productId, quantity: stockBalances.quantity, avgUnitCost: stockBalances.avgUnitCost })
      .from(stockBalances)
      .innerJoin(products, eq(products.id, stockBalances.productId))
      .where(and(...balanceConditions, isNull(products.deletedAt)))
      .orderBy(asc(products.productName));
  }

  if (balances.length === 0) {
    throw new ConflictError(
      input.binId || input.zoneId
        ? 'That location holds no bin-tracked stock to count.'
        : 'That warehouse holds no stock to count. Post a receipt or opening stock first.',
    );
  }

  return db.transaction(async (tx) => {
    const countNumber = await nextDocumentNumber(tx, tenantId, 'STOCK_COUNT');
    const frozenAt = new Date();

    const [countDoc] = await tx
      .insert(stockCounts)
      .values({
        tenantId,
        countNumber,
        countDate: input.countDate,
        warehouseId: input.warehouseId,
        // Both narrow which products get sheeted (via bin_stock, above) and
        // record which physical area the counter should walk.
        zoneId: input.zoneId,
        binId: input.binId,
        blindCount: input.blindCount,
        countedById: createdBy,
        remarks: input.remarks,
        status: 'IN_PROGRESS',
        frozenAt,
        totalLines: balances.length,
        countedLines: 0,
        varianceLines: 0,
        createdBy,
      })
      .returning();

    if (!countDoc) throw new Error('Failed to create stock count');

    await tx.insert(stockCountItems).values(
      balances.map((balance, index) => ({
        tenantId,
        stockCountId: countDoc.id,
        lineNumber: index + 1,
        productId: balance.productId,
        systemQuantity: Number(balance.quantity).toFixed(QTY),
        // Deliberately null, not zero — "not yet counted" must be
        // distinguishable from "counted and found to be zero".
        countedQuantity: null,
        unitCost: Number(balance.avgUnitCost).toFixed(QTY),
      })),
    );

    return countDoc;
  });
}

/** Records counted quantities and recomputes each line's variance. */
export async function recordCount(tenantId: string, id: string, input: RecordCountInput, updatedBy: string) {
  const existing = await getStockCountById(tenantId, id);
  if (existing.status !== 'IN_PROGRESS' && existing.status !== 'DRAFT') {
    throw new ConflictError(`Counts can no longer be entered on a ${existing.status.replace(/_/g, ' ').toLowerCase()} count`);
  }

  const itemById = new Map(existing.items.map((item) => [item.id, item]));
  for (const line of input.items) {
    if (!itemById.has(line.itemId)) throw new ConflictError('A counted line does not belong to this count');
  }

  return db.transaction(async (tx) => {
    for (const line of input.items) {
      const item = itemById.get(line.itemId)!;
      const variance = round4(line.countedQuantity - Number(item.systemQuantity));
      const varianceValue = round2(variance * Number(item.unitCost));

      await tx
        .update(stockCountItems)
        .set({
          countedQuantity: line.countedQuantity.toFixed(QTY),
          varianceQuantity: variance.toFixed(QTY),
          varianceValue: varianceValue.toFixed(MONEY),
          remarks: line.remarks,
          updatedAt: new Date(),
        })
        .where(and(eq(stockCountItems.id, line.itemId), eq(stockCountItems.tenantId, tenantId)));
    }

    // Re-derive the header tallies from the stored lines.
    const all = await tx
      .select({
        countedQuantity: stockCountItems.countedQuantity,
        varianceQuantity: stockCountItems.varianceQuantity,
        varianceValue: stockCountItems.varianceValue,
      })
      .from(stockCountItems)
      .where(and(eq(stockCountItems.stockCountId, id), eq(stockCountItems.tenantId, tenantId)));

    const countedLines = all.filter((l) => l.countedQuantity !== null).length;
    const varianceLines = all.filter((l) => Number(l.varianceQuantity) !== 0).length;
    const varianceValue = round2(all.reduce((sum, l) => sum + Number(l.varianceValue), 0));

    const [updated] = await tx
      .update(stockCounts)
      .set({
        countedLines,
        varianceLines,
        varianceValue: varianceValue.toFixed(MONEY),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(stockCounts.id, id), eq(stockCounts.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

export async function submitStockCount(tenantId: string, id: string, updatedBy: string) {
  const existing = await getStockCountById(tenantId, id);
  if (existing.status !== 'IN_PROGRESS') {
    throw new ConflictError(`Only a count in progress can be submitted (current status: ${existing.status})`);
  }

  const uncounted = existing.items.filter((item) => item.countedQuantity === null);
  if (uncounted.length > 0) {
    throw new ConflictError(
      `${uncounted.length} line(s) have not been counted yet. Enter a quantity on every line — a line left blank is not the same as a line counted as zero.`,
    );
  }

  const [updated] = await db
    .update(stockCounts)
    .set({ status: 'PENDING_APPROVAL', updatedBy, updatedAt: new Date() })
    .where(and(eq(stockCounts.id, id), eq(stockCounts.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

/**
 * Approves the count and turns its variances into a stock adjustment.
 *
 * Increases and decreases are split into two adjustments because an
 * adjustment carries a single direction — mixing them would need a signed
 * quantity, and losing the sign is how a shortage silently becomes a gain.
 * The adjustments are created APPROVED but not posted, so the existing
 * post step (and its permission) remains the only thing that moves stock.
 */
export async function decideStockCount(
  tenantId: string,
  id: string,
  input: DecideStockCountInput,
  approverId: string,
) {
  const existing = await getStockCountById(tenantId, id);
  if (existing.status !== 'PENDING_APPROVAL') {
    throw new ConflictError(`Only a count pending approval can be decided (current status: ${existing.status})`);
  }

  if (input.decision === 'REJECTED') {
    const [rejected] = await db
      .update(stockCounts)
      .set({
        status: 'IN_PROGRESS',
        approvalComments: input.comments,
        updatedBy: approverId,
        updatedAt: new Date(),
      })
      .where(and(eq(stockCounts.id, id), eq(stockCounts.tenantId, tenantId)))
      .returning();
    return { before: existing, after: rejected!, adjustmentIds: [] as string[] };
  }

  const variances = existing.items.filter((item) => Number(item.varianceQuantity) !== 0);

  return db.transaction(async (tx) => {
    const adjustmentIds: string[] = [];

    for (const direction of ['INCREASE', 'DECREASE'] as const) {
      const lines = variances.filter((item) =>
        direction === 'INCREASE' ? Number(item.varianceQuantity) > 0 : Number(item.varianceQuantity) < 0,
      );
      if (lines.length === 0) continue;

      const adjustmentNumber = await nextDocumentNumber(tx, tenantId, 'STOCK_ADJUSTMENT');
      const totalQuantity = lines.reduce((sum, l) => sum + Math.abs(Number(l.varianceQuantity)), 0);
      const totalValue = round2(lines.reduce((sum, l) => sum + Math.abs(Number(l.varianceValue)), 0));

      const [adjustment] = await tx
        .insert(stockAdjustments)
        .values({
          tenantId,
          adjustmentNumber,
          adjustmentDate: existing.countDate,
          warehouseId: existing.warehouseId,
          adjustmentType: direction,
          reason: 'PHYSICAL_COUNT',
          remarks: `Generated from physical count ${existing.countNumber}`,
          // Already authorised by approving the count; still requires the
          // separate post step to touch stock.
          status: 'APPROVED',
          approvedById: approverId,
          approvedAt: new Date(),
          approvalComments: input.comments,
          totalQuantity: totalQuantity.toFixed(QTY),
          totalValue: totalValue.toFixed(MONEY),
          createdBy: approverId,
        })
        .returning();

      if (!adjustment) throw new Error('Failed to create adjustment from count');
      adjustmentIds.push(adjustment.id);

      await tx.insert(stockAdjustmentItems).values(
        lines.map((line, index) => ({
          tenantId,
          stockAdjustmentId: adjustment.id,
          lineNumber: index + 1,
          productId: line.productId,
          systemQuantity: line.systemQuantity,
          physicalQuantity: line.countedQuantity,
          adjustmentQuantity: Math.abs(Number(line.varianceQuantity)).toFixed(QTY),
          unitCost: line.unitCost,
          lineValue: Math.abs(Number(line.varianceValue)).toFixed(MONEY),
          batchNumber: line.batchNumber,
          remarks: `Physical count ${existing.countNumber}`,
        })),
      );
    }

    const [approved] = await tx
      .update(stockCounts)
      .set({
        status: 'APPROVED',
        approvedById: approverId,
        approvedAt: new Date(),
        approvalComments: input.comments,
        // Only the first is linked; both are discoverable by their remarks.
        adjustmentId: adjustmentIds[0] ?? null,
        completedAt: adjustmentIds.length === 0 ? new Date() : null,
        updatedBy: approverId,
        updatedAt: new Date(),
      })
      .where(and(eq(stockCounts.id, id), eq(stockCounts.tenantId, tenantId)))
      .returning();

    return { before: existing, after: approved!, adjustmentIds };
  });
}

export async function cancelStockCount(tenantId: string, id: string, updatedBy: string) {
  const existing = await getStockCountById(tenantId, id);
  if (existing.status === 'APPROVED' || existing.status === 'COMPLETED') {
    throw new ConflictError('An approved count has already generated its adjustment and cannot be cancelled');
  }
  const [updated] = await db
    .update(stockCounts)
    .set({ status: 'CANCELLED', updatedBy, updatedAt: new Date() })
    .where(and(eq(stockCounts.id, id), eq(stockCounts.tenantId, tenantId)))
    .returning();
  return { before: existing, after: updated! };
}
