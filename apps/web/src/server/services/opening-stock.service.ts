import { and, asc, count, desc, eq, ilike, isNull } from 'drizzle-orm';
import type { CreateOpeningStockInput, OpeningStockListQuery, UpdateOpeningStockInput } from '@pon/shared';
import { db, openingStockItems, openingStocks, products, warehouses } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { applyStockMovement, lockBalancesInOrder } from './inventory.service';
import { nextDocumentNumber } from './number-series.service';

function notDeleted() {
  return isNull(openingStocks.deletedAt);
}

const MONEY = 2;
const QTY = 4;
const round2 = (value: number) => Math.round(value * 100) / 100;

export async function listOpeningStocks(tenantId: string, query: OpeningStockListQuery) {
  const conditions = [eq(openingStocks.tenantId, tenantId), notDeleted()];
  if (query.search) conditions.push(ilike(openingStocks.openingNumber, `%${query.search}%`));
  if (query.status) conditions.push(eq(openingStocks.status, query.status));
  if (query.warehouseId) conditions.push(eq(openingStocks.warehouseId, query.warehouseId));
  const where = and(...conditions);

  const sortColumn = {
    openingNumber: openingStocks.openingNumber,
    openingDate: openingStocks.openingDate,
    status: openingStocks.status,
    createdAt: openingStocks.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: openingStocks.id,
        openingNumber: openingStocks.openingNumber,
        openingDate: openingStocks.openingDate,
        financialYear: openingStocks.financialYear,
        warehouseId: openingStocks.warehouseId,
        warehouseName: warehouses.name,
        status: openingStocks.status,
        totalQuantity: openingStocks.totalQuantity,
        totalValue: openingStocks.totalValue,
        postedAt: openingStocks.postedAt,
        createdAt: openingStocks.createdAt,
      })
      .from(openingStocks)
      .innerJoin(warehouses, eq(warehouses.id, openingStocks.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(openingStocks).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getOpeningStockById(tenantId: string, id: string) {
  const opening = await db.query.openingStocks.findFirst({
    where: and(eq(openingStocks.id, id), eq(openingStocks.tenantId, tenantId), notDeleted()),
  });
  if (!opening) throw new NotFoundError('Opening stock');

  const [items, [warehouse]] = await Promise.all([
    db
      .select({
        id: openingStockItems.id,
        lineNumber: openingStockItems.lineNumber,
        productId: openingStockItems.productId,
        productName: products.productName,
        sku: products.sku,
        quantity: openingStockItems.quantity,
        unitCost: openingStockItems.unitCost,
        totalValue: openingStockItems.totalValue,
        batchNumber: openingStockItems.batchNumber,
      })
      .from(openingStockItems)
      .innerJoin(products, eq(products.id, openingStockItems.productId))
      .where(and(eq(openingStockItems.openingStockId, id), eq(openingStockItems.tenantId, tenantId)))
      .orderBy(asc(openingStockItems.lineNumber)),
    db.select().from(warehouses).where(eq(warehouses.id, opening.warehouseId)).limit(1),
  ]);

  return { ...opening, items, warehouse: warehouse ?? null };
}

function computeTotals(items: CreateOpeningStockInput['items']) {
  const lines = items.map((item) => round2(item.quantity * item.unitCost));
  return {
    lines,
    quantity: items.reduce((sum, item) => sum + item.quantity, 0),
    value: round2(lines.reduce((a, b) => a + b, 0)),
  };
}

export async function createOpeningStock(tenantId: string, input: CreateOpeningStockInput, createdBy: string) {
  const totals = computeTotals(input.items);

  return db.transaction(async (tx) => {
    const openingNumber = await nextDocumentNumber(tx, tenantId, 'OPENING_STOCK');

    const [opening] = await tx
      .insert(openingStocks)
      .values({
        tenantId,
        openingNumber,
        openingDate: input.openingDate,
        financialYear: input.financialYear,
        warehouseId: input.warehouseId,
        remarks: input.remarks,
        status: 'DRAFT',
        totalQuantity: totals.quantity.toFixed(QTY),
        totalValue: totals.value.toFixed(MONEY),
        createdBy,
      })
      .returning();

    if (!opening) throw new Error('Failed to create opening stock');

    await tx.insert(openingStockItems).values(
      input.items.map((item, index) => ({
        tenantId,
        openingStockId: opening.id,
        lineNumber: index + 1,
        productId: item.productId,
        quantity: item.quantity.toFixed(QTY),
        unitCost: item.unitCost.toFixed(QTY),
        totalValue: totals.lines[index]!.toFixed(MONEY),
        batchNumber: item.batchNumber,
      })),
    );

    return opening;
  });
}

export async function updateOpeningStock(tenantId: string, id: string, input: UpdateOpeningStockInput, updatedBy: string) {
  const existing = await getOpeningStockById(tenantId, id);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError(`Opening stock in status ${existing.status} can no longer be edited`);
  }

  return db.transaction(async (tx) => {
    const totals = input.items ? computeTotals(input.items) : null;

    if (input.items && totals) {
      await tx
        .delete(openingStockItems)
        .where(and(eq(openingStockItems.openingStockId, id), eq(openingStockItems.tenantId, tenantId)));
      await tx.insert(openingStockItems).values(
        input.items.map((item, index) => ({
          tenantId,
          openingStockId: id,
          lineNumber: index + 1,
          productId: item.productId,
          quantity: item.quantity.toFixed(QTY),
          unitCost: item.unitCost.toFixed(QTY),
          totalValue: totals.lines[index]!.toFixed(MONEY),
          batchNumber: item.batchNumber,
        })),
      );
    }

    const [updated] = await tx
      .update(openingStocks)
      .set({
        openingDate: input.openingDate,
        financialYear: input.financialYear,
        warehouseId: input.warehouseId,
        remarks: input.remarks,
        ...(totals ? { totalQuantity: totals.quantity.toFixed(QTY), totalValue: totals.value.toFixed(MONEY) } : {}),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(openingStocks.id, id), eq(openingStocks.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

/**
 * Posts opening balances through the ledger.
 *
 * The spec is explicit that opening stock must not be written straight into
 * the balance — it goes through applyStockMovement like any other movement,
 * so the resulting quantity always has a transaction behind it and the ledger
 * reconciles to the balance from the very first row.
 */
export async function postOpeningStock(tenantId: string, id: string, userId: string) {
  const existing = await getOpeningStockById(tenantId, id);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError(`Only draft opening stock can be posted (current status: ${existing.status})`);
  }
  if (existing.items.length === 0) throw new ConflictError('This opening stock has no lines to post');

  return db.transaction(async (tx) => {
    await lockBalancesInOrder(
      tx,
      tenantId,
      existing.items.map((item) => ({ productId: item.productId, warehouseId: existing.warehouseId })),
    );

    for (const item of existing.items) {
      await applyStockMovement(tx, {
        tenantId,
        productId: item.productId,
        warehouseId: existing.warehouseId,
        txnType: 'OPENING_STOCK',
        txnDate: existing.openingDate,
        inQuantity: Number(item.quantity),
        unitCost: Number(item.unitCost),
        batchNumber: item.batchNumber ?? undefined,
        referenceType: 'OPENING_STOCK',
        referenceId: existing.id,
        referenceNumber: existing.openingNumber,
        createdBy: userId,
      });
    }

    const [posted] = await tx
      .update(openingStocks)
      .set({ status: 'POSTED', postedAt: new Date(), postedBy: userId, updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(openingStocks.id, id), eq(openingStocks.tenantId, tenantId)))
      .returning();

    return { before: existing, after: posted! };
  });
}

export async function deleteOpeningStock(tenantId: string, id: string, deletedBy: string) {
  const existing = await getOpeningStockById(tenantId, id);
  if (existing.status !== 'DRAFT') throw new ConflictError('Only draft opening stock can be deleted');
  await db
    .update(openingStocks)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(openingStocks.id, id), eq(openingStocks.tenantId, tenantId)));
  return existing;
}
