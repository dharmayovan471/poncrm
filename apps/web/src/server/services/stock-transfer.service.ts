import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import {
  PERMISSIONS,
  TRANSFER_DISPATCHABLE_STATUSES,
  TRANSFER_RECEIVABLE_STATUSES,
  type CreateTransferInput,
  type DispatchTransferInput,
  type ReceiveTransferInput,
  type TransferListQuery,
} from '@pon/shared';
import { bins, db, products, stockBalances, stockTransferItems, stockTransfers, warehouses } from '../db';
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/http';
import { applyStockMovement, lockBalancesInOrder } from './inventory.service';
import { nextDocumentNumber, type DbLike } from './number-series.service';
import { createPickTask, createPutawayTask } from './warehouse-ops.service';
import { assertWarehouseTypeAllowsTransaction } from './warehouse.service';
import { getWarehouseScope } from './warehouse-scope.service';
import { hasPermission } from '../middleware/require-permission';

function notDeleted() {
  return isNull(stockTransfers.deletedAt);
}

const QTY = 4;

/**
 * Adjusts the in-transit counter on a balance row.
 *
 * In-transit stock belongs to neither warehouse's on-hand quantity — it has
 * left the source but has not arrived. It is tracked against the DESTINATION
 * so "what is coming to me" is answerable, which is what a receiving
 * warehouse actually needs to know.
 */
async function adjustInTransit(
  tx: DbLike,
  tenantId: string,
  productId: string,
  warehouseId: string,
  delta: number,
): Promise<void> {
  const [existing] = await tx
    .select({ id: stockBalances.id })
    .from(stockBalances)
    .where(
      and(
        eq(stockBalances.tenantId, tenantId),
        eq(stockBalances.productId, productId),
        eq(stockBalances.warehouseId, warehouseId),
      ),
    )
    .limit(1);

  if (existing) {
    await tx
      .update(stockBalances)
      .set({
        // Relative increment, for the same reason every other counter uses one.
        inTransitQuantity: sql`${stockBalances.inTransitQuantity} + ${delta.toFixed(QTY)}`,
        updatedAt: new Date(),
      })
      .where(eq(stockBalances.id, existing.id));
    return;
  }

  // The destination may never have held this product — create the row so the
  // incoming quantity is visible before it arrives.
  await tx.insert(stockBalances).values({
    tenantId,
    productId,
    warehouseId,
    quantity: '0',
    inTransitQuantity: delta.toFixed(QTY),
    updatedAt: new Date(),
  });
}

export async function listTransfers(tenantId: string, query: TransferListQuery) {
  const conditions = [eq(stockTransfers.tenantId, tenantId), notDeleted()];
  if (query.search) conditions.push(ilike(stockTransfers.transferNumber, `%${query.search}%`));
  if (query.status) conditions.push(eq(stockTransfers.status, query.status));
  if (query.sourceWarehouseId) conditions.push(eq(stockTransfers.sourceWarehouseId, query.sourceWarehouseId));
  if (query.destinationWarehouseId) conditions.push(eq(stockTransfers.destinationWarehouseId, query.destinationWarehouseId));
  if (query.dateFrom) conditions.push(gte(stockTransfers.transferDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(stockTransfers.transferDate, query.dateTo));

  const scope = getWarehouseScope();
  if (!scope.unrestricted) {
    conditions.push(
      or(
        inArray(stockTransfers.sourceWarehouseId, scope.warehouseIds),
        inArray(stockTransfers.destinationWarehouseId, scope.warehouseIds),
      )!,
    );
  }
  const where = and(...conditions);

  const sortColumn = {
    transferNumber: stockTransfers.transferNumber,
    transferDate: stockTransfers.transferDate,
    status: stockTransfers.status,
    createdAt: stockTransfers.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const source = warehouses;
  const [rows, totalRows] = await Promise.all([
    db
      .select({
        id: stockTransfers.id,
        transferNumber: stockTransfers.transferNumber,
        transferDate: stockTransfers.transferDate,
        sourceWarehouseId: stockTransfers.sourceWarehouseId,
        sourceWarehouseName: source.name,
        destinationWarehouseId: stockTransfers.destinationWarehouseId,
        status: stockTransfers.status,
        dispatchedAt: stockTransfers.dispatchedAt,
        completedAt: stockTransfers.completedAt,
        createdAt: stockTransfers.createdAt,
      })
      .from(stockTransfers)
      .innerJoin(source, eq(source.id, stockTransfers.sourceWarehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(stockTransfers).where(where),
  ]);

  // Destination name needs a second lookup — one join per warehouse alias would
  // shadow the first in Drizzle's select shape.
  const destinationIds = [...new Set(rows.map((r) => r.destinationWarehouseId))];
  const destinations = destinationIds.length
    ? await db.select({ id: warehouses.id, name: warehouses.name }).from(warehouses).where(eq(warehouses.tenantId, tenantId))
    : [];
  const destinationName = new Map(destinations.map((d) => [d.id, d.name]));

  const items = rows.map((r) => ({ ...r, destinationWarehouseName: destinationName.get(r.destinationWarehouseId) ?? '—' }));
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getTransferById(tenantId: string, id: string) {
  const transfer = await db.query.stockTransfers.findFirst({
    where: and(eq(stockTransfers.id, id), eq(stockTransfers.tenantId, tenantId), notDeleted()),
  });
  if (!transfer) throw new NotFoundError('Stock transfer');

  // Every mutating action in this file (approve/dispatch/receive/cancel) reads
  // through here first, so checking scope once here protects all of them.
  const scope = getWarehouseScope();
  if (!scope.unrestricted && !scope.warehouseIds.includes(transfer.sourceWarehouseId) && !scope.warehouseIds.includes(transfer.destinationWarehouseId)) {
    throw new NotFoundError('Stock transfer');
  }

  const [items, warehouseRows] = await Promise.all([
    db
      .select({
        id: stockTransferItems.id,
        lineNumber: stockTransferItems.lineNumber,
        productId: stockTransferItems.productId,
        productName: products.productName,
        sku: products.sku,
        quantity: stockTransferItems.quantity,
        dispatchedQuantity: stockTransferItems.dispatchedQuantity,
        receivedQuantity: stockTransferItems.receivedQuantity,
        unitCost: stockTransferItems.unitCost,
        batchNumber: stockTransferItems.batchNumber,
        remarks: stockTransferItems.remarks,
        sourceBinId: stockTransferItems.sourceBinId,
        destinationBinId: stockTransferItems.destinationBinId,
      })
      .from(stockTransferItems)
      .innerJoin(products, eq(products.id, stockTransferItems.productId))
      .where(and(eq(stockTransferItems.stockTransferId, id), eq(stockTransferItems.tenantId, tenantId)))
      .orderBy(asc(stockTransferItems.lineNumber)),
    db.select({ id: warehouses.id, name: warehouses.name }).from(warehouses).where(eq(warehouses.tenantId, tenantId)),
  ]);

  const nameById = new Map(warehouseRows.map((w) => [w.id, w.name]));

  const binIds = [...new Set(items.flatMap((i) => [i.sourceBinId, i.destinationBinId]).filter((v): v is string => v !== null))];
  const binRows = binIds.length
    ? await db.select({ id: bins.id, locationCode: bins.locationCode }).from(bins).where(inArray(bins.id, binIds))
    : [];
  const binCodeById = new Map(binRows.map((b) => [b.id, b.locationCode]));

  return {
    ...transfer,
    sourceWarehouseName: nameById.get(transfer.sourceWarehouseId) ?? '—',
    destinationWarehouseName: nameById.get(transfer.destinationWarehouseId) ?? '—',
    items: items.map((item) => ({
      ...item,
      pendingDispatch: Number(item.quantity) - Number(item.dispatchedQuantity),
      inTransit: Number(item.dispatchedQuantity) - Number(item.receivedQuantity),
      sourceBinCode: item.sourceBinId ? (binCodeById.get(item.sourceBinId) ?? null) : null,
      destinationBinCode: item.destinationBinId ? (binCodeById.get(item.destinationBinId) ?? null) : null,
    })),
  };
}

export async function createTransfer(tenantId: string, input: CreateTransferInput, createdBy: string) {
  const scope = getWarehouseScope();
  if (!scope.unrestricted) {
    const bothInScope =
      scope.warehouseIds.includes(input.sourceWarehouseId) && scope.warehouseIds.includes(input.destinationWarehouseId);
    if (!bothInScope && !hasPermission(PERMISSIONS.WAREHOUSE_TRANSFER_CROSS_SCOPE)) {
      throw new ForbiddenError(PERMISSIONS.WAREHOUSE_TRANSFER_CROSS_SCOPE);
    }
  }

  return db.transaction(async (tx) => {
    const [sourceWarehouse, destinationWarehouse] = await Promise.all([
      tx.query.warehouses.findFirst({ where: eq(warehouses.id, input.sourceWarehouseId) }),
      tx.query.warehouses.findFirst({ where: eq(warehouses.id, input.destinationWarehouseId) }),
    ]);
    if (!sourceWarehouse || !destinationWarehouse) throw new NotFoundError('Warehouse');
    assertWarehouseTypeAllowsTransaction(sourceWarehouse.warehouseType, 'STOCK_TRANSFER_OUT');
    assertWarehouseTypeAllowsTransaction(destinationWarehouse.warehouseType, 'STOCK_TRANSFER_IN');

    const transferNumber = await nextDocumentNumber(tx, tenantId, 'STOCK_TRANSFER');

    const [transfer] = await tx
      .insert(stockTransfers)
      .values({
        tenantId,
        transferNumber,
        transferDate: input.transferDate,
        sourceWarehouseId: input.sourceWarehouseId,
        destinationWarehouseId: input.destinationWarehouseId,
        remarks: input.remarks,
        status: 'DRAFT',
        createdBy,
      })
      .returning();

    if (!transfer) throw new Error('Failed to create stock transfer');

    await tx.insert(stockTransferItems).values(
      input.items.map((item, index) => ({
        tenantId,
        stockTransferId: transfer.id,
        lineNumber: index + 1,
        productId: item.productId,
        quantity: item.quantity.toFixed(QTY),
        batchNumber: item.batchNumber,
        remarks: item.remarks,
      })),
    );

    return transfer;
  });
}

export async function approveTransfer(tenantId: string, id: string, approverId: string) {
  const existing = await getTransferById(tenantId, id);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError(`Only a draft transfer can be approved (current status: ${existing.status})`);
  }

  const [updated] = await db
    .update(stockTransfers)
    .set({ status: 'APPROVED', approvedById: approverId, approvedAt: new Date(), updatedBy: approverId, updatedAt: new Date() })
    .where(and(eq(stockTransfers.id, id), eq(stockTransfers.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

/**
 * Step one of the move: stock leaves the source and becomes in-transit.
 *
 * This is the half of a transfer the spec cares most about — the destination
 * balance is NOT touched here. Until someone receives it, the stock exists
 * only as an in-transit quantity, so it can't be sold or issued from either
 * end while it is on a lorry.
 */
export async function dispatchTransfer(tenantId: string, id: string, input: DispatchTransferInput, userId: string) {
  const existing = await getTransferById(tenantId, id);
  if (!(TRANSFER_DISPATCHABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`A transfer must be approved before dispatch (current status: ${existing.status})`);
  }

  const lineById = new Map(existing.items.map((item) => [item.id, item]));
  for (const line of input.items) {
    const item = lineById.get(line.transferItemId);
    if (!item) throw new ConflictError('A dispatch line does not belong to this transfer');
    if (line.dispatchQuantity > item.pendingDispatch) {
      throw new ConflictError(
        `Cannot dispatch ${line.dispatchQuantity} — only ${item.pendingDispatch} remain undispatched on that line`,
      );
    }
  }

  const dispatching = input.items.filter((line) => line.dispatchQuantity > 0);
  if (dispatching.length === 0) throw new ConflictError('Enter a quantity on at least one line');

  return db.transaction(async (tx) => {
    // Lock both ends: the source loses stock, the destination gains in-transit.
    await lockBalancesInOrder(tx, tenantId, [
      ...dispatching.map((l) => ({ productId: lineById.get(l.transferItemId)!.productId, warehouseId: existing.sourceWarehouseId })),
      ...dispatching.map((l) => ({ productId: lineById.get(l.transferItemId)!.productId, warehouseId: existing.destinationWarehouseId })),
    ]);

    for (const line of dispatching) {
      const item = lineById.get(line.transferItemId)!;

      // OUT of the source. Refuses to go negative, rolling the whole dispatch back.
      const movement = await applyStockMovement(tx, {
        tenantId,
        productId: item.productId,
        warehouseId: existing.sourceWarehouseId,
        txnType: 'STOCK_TRANSFER_OUT',
        txnDate: input.dispatchDate,
        outQuantity: line.dispatchQuantity,
        batchNumber: item.batchNumber ?? undefined,
        referenceType: 'STOCK_TRANSFER',
        referenceId: existing.id,
        referenceNumber: existing.transferNumber,
        createdBy: userId,
      });

      // Carry the source's average cost so the destination values it the same.
      await tx
        .update(stockTransferItems)
        .set({
          dispatchedQuantity: sql`${stockTransferItems.dispatchedQuantity} + ${line.dispatchQuantity.toFixed(QTY)}`,
          unitCost: movement.avgUnitCost.toFixed(QTY),
          updatedAt: new Date(),
        })
        .where(and(eq(stockTransferItems.id, item.id), eq(stockTransferItems.tenantId, tenantId)));

      await adjustInTransit(tx, tenantId, item.productId, existing.destinationWarehouseId, line.dispatchQuantity);

      // Soft integration: a task record only, never a gate on dispatch itself.
      await createPickTask(tx, {
        tenantId,
        warehouseId: existing.sourceWarehouseId,
        sourceDocType: 'STOCK_TRANSFER',
        sourceDocId: existing.id,
        sourceDocNumber: existing.transferNumber,
        productId: item.productId,
        requestedQuantity: line.dispatchQuantity,
        createdBy: userId,
      });
    }

    const [updated] = await tx
      .update(stockTransfers)
      .set({
        status: 'DISPATCHED',
        dispatchedAt: new Date(),
        dispatchedBy: userId,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(and(eq(stockTransfers.id, id), eq(stockTransfers.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

/**
 * Step two: stock arrives and becomes on-hand at the destination.
 *
 * Received quantity may legitimately trail dispatched — a shortage in transit.
 * That difference stays visible as in-transit until the transfer is closed,
 * rather than being silently written off here.
 */
export async function receiveTransfer(tenantId: string, id: string, input: ReceiveTransferInput, userId: string) {
  const existing = await getTransferById(tenantId, id);
  if (!(TRANSFER_RECEIVABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`Nothing is in transit on this transfer (current status: ${existing.status})`);
  }

  const lineById = new Map(existing.items.map((item) => [item.id, item]));
  for (const line of input.items) {
    const item = lineById.get(line.transferItemId);
    if (!item) throw new ConflictError('A receipt line does not belong to this transfer');
    if (line.receiveQuantity > item.inTransit) {
      throw new ConflictError(`Cannot receive ${line.receiveQuantity} — only ${item.inTransit} of that line is in transit`);
    }
  }

  const receiving = input.items.filter((line) => line.receiveQuantity > 0);
  if (receiving.length === 0) throw new ConflictError('Enter a quantity on at least one line');

  return db.transaction(async (tx) => {
    await lockBalancesInOrder(
      tx,
      tenantId,
      receiving.map((l) => ({ productId: lineById.get(l.transferItemId)!.productId, warehouseId: existing.destinationWarehouseId })),
    );

    for (const line of receiving) {
      const item = lineById.get(line.transferItemId)!;

      await applyStockMovement(tx, {
        tenantId,
        productId: item.productId,
        warehouseId: existing.destinationWarehouseId,
        txnType: 'STOCK_TRANSFER_IN',
        txnDate: input.receiptDate,
        inQuantity: line.receiveQuantity,
        unitCost: Number(item.unitCost),
        batchNumber: item.batchNumber ?? undefined,
        referenceType: 'STOCK_TRANSFER',
        referenceId: existing.id,
        referenceNumber: existing.transferNumber,
        createdBy: userId,
      });

      await tx
        .update(stockTransferItems)
        .set({
          receivedQuantity: sql`${stockTransferItems.receivedQuantity} + ${line.receiveQuantity.toFixed(QTY)}`,
          updatedAt: new Date(),
        })
        .where(and(eq(stockTransferItems.id, item.id), eq(stockTransferItems.tenantId, tenantId)));

      // The stock has landed, so it is no longer in transit.
      await adjustInTransit(tx, tenantId, item.productId, existing.destinationWarehouseId, -line.receiveQuantity);

      await createPutawayTask(tx, {
        tenantId,
        warehouseId: existing.destinationWarehouseId,
        sourceDocType: 'STOCK_TRANSFER',
        sourceDocId: existing.id,
        sourceDocNumber: existing.transferNumber,
        productId: item.productId,
        quantity: line.receiveQuantity,
        createdBy: userId,
      });
    }

    // Re-read to decide whether anything is still outstanding.
    const after = await tx
      .select({ quantity: stockTransferItems.quantity, received: stockTransferItems.receivedQuantity })
      .from(stockTransferItems)
      .where(and(eq(stockTransferItems.stockTransferId, id), eq(stockTransferItems.tenantId, tenantId)));

    const fullyReceived = after.every((line) => Number(line.received) >= Number(line.quantity));

    const [updated] = await tx
      .update(stockTransfers)
      .set({
        status: fullyReceived ? 'COMPLETED' : 'PARTIALLY_RECEIVED',
        completedAt: fullyReceived ? new Date() : null,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(and(eq(stockTransfers.id, id), eq(stockTransfers.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

export async function cancelTransfer(tenantId: string, id: string, reason: string, userId: string) {
  const existing = await getTransferById(tenantId, id);
  // Once stock has left the source, cancelling would strand it in transit.
  if (existing.status !== 'DRAFT' && existing.status !== 'APPROVED') {
    throw new ConflictError(
      `A transfer in status ${existing.status} cannot be cancelled — stock has already been dispatched. Receive it back instead.`,
    );
  }

  const [updated] = await db
    .update(stockTransfers)
    .set({ status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason, updatedBy: userId, updatedAt: new Date() })
    .where(and(eq(stockTransfers.id, id), eq(stockTransfers.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}
