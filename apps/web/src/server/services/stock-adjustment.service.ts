import { and, asc, count, desc, eq, gte, ilike, isNull, lte, sql } from 'drizzle-orm';
import {
  ADJUSTMENT_EDITABLE_STATUSES,
  type AdjustmentListQuery,
  type CreateAdjustmentInput,
  type DecideAdjustmentInput,
  type UpdateAdjustmentInput,
} from '@pon/shared';
import { db, products, stockAdjustmentItems, stockAdjustments, stockBalances, warehouses } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { applyStockMovement, lockBalancesInOrder } from './inventory.service';
import { nextDocumentNumber } from './number-series.service';

function notDeleted() {
  return isNull(stockAdjustments.deletedAt);
}

const MONEY = 2;
const QTY = 4;
const round2 = (value: number) => Math.round(value * 100) / 100;

export async function listAdjustments(tenantId: string, query: AdjustmentListQuery) {
  const conditions = [eq(stockAdjustments.tenantId, tenantId), notDeleted()];
  if (query.search) conditions.push(ilike(stockAdjustments.adjustmentNumber, `%${query.search}%`));
  if (query.status) conditions.push(eq(stockAdjustments.status, query.status));
  if (query.adjustmentType) conditions.push(eq(stockAdjustments.adjustmentType, query.adjustmentType));
  if (query.warehouseId) conditions.push(eq(stockAdjustments.warehouseId, query.warehouseId));
  if (query.dateFrom) conditions.push(gte(stockAdjustments.adjustmentDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(stockAdjustments.adjustmentDate, query.dateTo));
  const where = and(...conditions);

  const sortColumn = {
    adjustmentNumber: stockAdjustments.adjustmentNumber,
    adjustmentDate: stockAdjustments.adjustmentDate,
    status: stockAdjustments.status,
    createdAt: stockAdjustments.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: stockAdjustments.id,
        adjustmentNumber: stockAdjustments.adjustmentNumber,
        adjustmentDate: stockAdjustments.adjustmentDate,
        warehouseId: stockAdjustments.warehouseId,
        warehouseName: warehouses.name,
        adjustmentType: stockAdjustments.adjustmentType,
        reason: stockAdjustments.reason,
        status: stockAdjustments.status,
        totalQuantity: stockAdjustments.totalQuantity,
        totalValue: stockAdjustments.totalValue,
        postedAt: stockAdjustments.postedAt,
        createdAt: stockAdjustments.createdAt,
      })
      .from(stockAdjustments)
      .innerJoin(warehouses, eq(warehouses.id, stockAdjustments.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(stockAdjustments).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getAdjustmentById(tenantId: string, id: string) {
  const adjustment = await db.query.stockAdjustments.findFirst({
    where: and(eq(stockAdjustments.id, id), eq(stockAdjustments.tenantId, tenantId), notDeleted()),
  });
  if (!adjustment) throw new NotFoundError('Stock adjustment');

  const [items, [warehouse]] = await Promise.all([
    db
      .select({
        id: stockAdjustmentItems.id,
        lineNumber: stockAdjustmentItems.lineNumber,
        productId: stockAdjustmentItems.productId,
        productName: products.productName,
        sku: products.sku,
        systemQuantity: stockAdjustmentItems.systemQuantity,
        physicalQuantity: stockAdjustmentItems.physicalQuantity,
        adjustmentQuantity: stockAdjustmentItems.adjustmentQuantity,
        unitCost: stockAdjustmentItems.unitCost,
        lineValue: stockAdjustmentItems.lineValue,
        batchNumber: stockAdjustmentItems.batchNumber,
        remarks: stockAdjustmentItems.remarks,
      })
      .from(stockAdjustmentItems)
      .innerJoin(products, eq(products.id, stockAdjustmentItems.productId))
      .where(and(eq(stockAdjustmentItems.stockAdjustmentId, id), eq(stockAdjustmentItems.tenantId, tenantId)))
      .orderBy(asc(stockAdjustmentItems.lineNumber)),
    db.select().from(warehouses).where(eq(warehouses.id, adjustment.warehouseId)).limit(1),
  ]);

  return { ...adjustment, items, warehouse: warehouse ?? null };
}

/** Current on-hand and average cost, so a draft line can show the variance it will correct. */
async function snapshotBalances(tenantId: string, warehouseId: string, productIds: string[]) {
  if (productIds.length === 0) return new Map<string, { quantity: number; avgUnitCost: number }>();
  const rows = await db
    .select({
      productId: stockBalances.productId,
      quantity: stockBalances.quantity,
      avgUnitCost: stockBalances.avgUnitCost,
    })
    .from(stockBalances)
    .where(and(eq(stockBalances.tenantId, tenantId), eq(stockBalances.warehouseId, warehouseId)));

  return new Map(
    rows
      .filter((r) => productIds.includes(r.productId))
      .map((r) => [r.productId, { quantity: Number(r.quantity), avgUnitCost: Number(r.avgUnitCost) }]),
  );
}

export async function createAdjustment(tenantId: string, input: CreateAdjustmentInput, createdBy: string) {
  const balances = await snapshotBalances(tenantId, input.warehouseId, input.items.map((i) => i.productId));

  return db.transaction(async (tx) => {
    const adjustmentNumber = await nextDocumentNumber(tx, tenantId, 'STOCK_ADJUSTMENT');

    let totalQuantity = 0;
    let totalValue = 0;
    const lines = input.items.map((item) => {
      const balance = balances.get(item.productId);
      const unitCost = balance?.avgUnitCost ?? 0;
      const lineValue = round2(item.adjustmentQuantity * unitCost);
      totalQuantity += item.adjustmentQuantity;
      totalValue += lineValue;
      return { item, systemQuantity: balance?.quantity ?? 0, unitCost, lineValue };
    });

    const [adjustment] = await tx
      .insert(stockAdjustments)
      .values({
        tenantId,
        adjustmentNumber,
        adjustmentDate: input.adjustmentDate,
        warehouseId: input.warehouseId,
        adjustmentType: input.adjustmentType,
        reason: input.reason,
        remarks: input.remarks,
        status: 'DRAFT',
        totalQuantity: totalQuantity.toFixed(QTY),
        totalValue: round2(totalValue).toFixed(MONEY),
        createdBy,
      })
      .returning();

    if (!adjustment) throw new Error('Failed to create stock adjustment');

    await tx.insert(stockAdjustmentItems).values(
      lines.map(({ item, systemQuantity, unitCost, lineValue }, index) => ({
        tenantId,
        stockAdjustmentId: adjustment.id,
        lineNumber: index + 1,
        productId: item.productId,
        systemQuantity: systemQuantity.toFixed(QTY),
        physicalQuantity: item.physicalQuantity !== undefined ? item.physicalQuantity.toFixed(QTY) : null,
        adjustmentQuantity: item.adjustmentQuantity.toFixed(QTY),
        unitCost: unitCost.toFixed(QTY),
        lineValue: lineValue.toFixed(MONEY),
        batchNumber: item.batchNumber,
        remarks: item.remarks,
      })),
    );

    return adjustment;
  });
}

export async function updateAdjustment(tenantId: string, id: string, input: UpdateAdjustmentInput, updatedBy: string) {
  const existing = await getAdjustmentById(tenantId, id);
  if (!(ADJUSTMENT_EDITABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`A stock adjustment in status ${existing.status} can no longer be edited`);
  }

  const warehouseId = input.warehouseId ?? existing.warehouseId;
  const balances = input.items
    ? await snapshotBalances(tenantId, warehouseId, input.items.map((i) => i.productId))
    : null;

  return db.transaction(async (tx) => {
    let totals: { quantity: number; value: number } | null = null;

    if (input.items && balances) {
      await tx
        .delete(stockAdjustmentItems)
        .where(and(eq(stockAdjustmentItems.stockAdjustmentId, id), eq(stockAdjustmentItems.tenantId, tenantId)));

      let quantity = 0;
      let value = 0;
      await tx.insert(stockAdjustmentItems).values(
        input.items.map((item, index) => {
          const balance = balances.get(item.productId);
          const unitCost = balance?.avgUnitCost ?? 0;
          const lineValue = round2(item.adjustmentQuantity * unitCost);
          quantity += item.adjustmentQuantity;
          value += lineValue;
          return {
            tenantId,
            stockAdjustmentId: id,
            lineNumber: index + 1,
            productId: item.productId,
            systemQuantity: (balance?.quantity ?? 0).toFixed(QTY),
            physicalQuantity: item.physicalQuantity !== undefined ? item.physicalQuantity.toFixed(QTY) : null,
            adjustmentQuantity: item.adjustmentQuantity.toFixed(QTY),
            unitCost: unitCost.toFixed(QTY),
            lineValue: lineValue.toFixed(MONEY),
            batchNumber: item.batchNumber,
            remarks: item.remarks,
          };
        }),
      );
      totals = { quantity, value: round2(value) };
    }

    const [updated] = await tx
      .update(stockAdjustments)
      .set({
        adjustmentDate: input.adjustmentDate,
        warehouseId: input.warehouseId,
        adjustmentType: input.adjustmentType,
        reason: input.reason,
        remarks: input.remarks,
        ...(totals ? { totalQuantity: totals.quantity.toFixed(QTY), totalValue: totals.value.toFixed(MONEY) } : {}),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(stockAdjustments.id, id), eq(stockAdjustments.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

export async function submitAdjustment(tenantId: string, id: string, updatedBy: string) {
  const existing = await getAdjustmentById(tenantId, id);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError(`Only a draft adjustment can be submitted (current status: ${existing.status})`);
  }

  const [updated] = await db
    .update(stockAdjustments)
    .set({ status: 'PENDING_APPROVAL', updatedBy, updatedAt: new Date() })
    .where(and(eq(stockAdjustments.id, id), eq(stockAdjustments.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

export async function decideAdjustment(tenantId: string, id: string, input: DecideAdjustmentInput, approverId: string) {
  const existing = await getAdjustmentById(tenantId, id);
  if (existing.status !== 'PENDING_APPROVAL') {
    throw new ConflictError(`Only an adjustment pending approval can be decided (current status: ${existing.status})`);
  }

  const approved = input.decision === 'APPROVED';
  const [updated] = await db
    .update(stockAdjustments)
    .set({
      status: approved ? 'APPROVED' : 'REJECTED',
      approvedById: approverId,
      approvedAt: new Date(),
      approvalComments: input.comments,
      updatedBy: approverId,
      updatedAt: new Date(),
    })
    .where(and(eq(stockAdjustments.id, id), eq(stockAdjustments.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

/**
 * Applies an approved adjustment to stock, in one transaction.
 *
 * An INCREASE brings units in at the balance's current average cost, so a
 * correction does not silently reprice the stock. A DECREASE consumes at that
 * same average. applyStockMovement refuses to drive a balance negative, so an
 * over-decrease fails here and the whole posting rolls back.
 */
export async function postAdjustment(tenantId: string, id: string, userId: string) {
  const existing = await getAdjustmentById(tenantId, id);
  if (existing.status !== 'APPROVED') {
    throw new ConflictError(`Only an approved adjustment can be posted (current status: ${existing.status})`);
  }
  if (existing.items.length === 0) throw new ConflictError('This adjustment has no lines to post');

  const isIncrease = existing.adjustmentType === 'INCREASE';

  return db.transaction(async (tx) => {
    await lockBalancesInOrder(
      tx,
      tenantId,
      existing.items.map((item) => ({ productId: item.productId, warehouseId: existing.warehouseId })),
    );

    for (const item of existing.items) {
      const quantity = Number(item.adjustmentQuantity);
      if (quantity <= 0) continue;

      await applyStockMovement(tx, {
        tenantId,
        productId: item.productId,
        warehouseId: existing.warehouseId,
        txnType: 'STOCK_ADJUSTMENT',
        txnDate: existing.adjustmentDate,
        ...(isIncrease ? { inQuantity: quantity } : { outQuantity: quantity }),
        // Increases enter at the existing average so a correction is quantity-only.
        unitCost: isIncrease ? Number(item.unitCost) : undefined,
        batchNumber: item.batchNumber ?? undefined,
        referenceType: 'STOCK_ADJUSTMENT',
        referenceId: existing.id,
        referenceNumber: existing.adjustmentNumber,
        createdBy: userId,
      });
    }

    const [posted] = await tx
      .update(stockAdjustments)
      .set({ status: 'POSTED', postedAt: new Date(), postedBy: userId, updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(stockAdjustments.id, id), eq(stockAdjustments.tenantId, tenantId)))
      .returning();

    return { before: existing, after: posted! };
  });
}

export async function deleteAdjustment(tenantId: string, id: string, deletedBy: string) {
  const existing = await getAdjustmentById(tenantId, id);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError('Only a draft adjustment can be deleted');
  }
  await db
    .update(stockAdjustments)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(stockAdjustments.id, id), eq(stockAdjustments.tenantId, tenantId)));
  return existing;
}
