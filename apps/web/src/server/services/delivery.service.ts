import { and, asc, count, desc, eq, gte, ilike, isNull, lte, or, sql } from 'drizzle-orm';
import { SALE_ORDER_DISPATCHABLE_STATUSES, type CreateDeliveryInput, type DeliveryListQuery } from '@pon/shared';
import { customers, db, deliveries, deliveryItems, drivers, products, saleOrderItems, saleOrders, transporters, vehicles, warehouses } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { allocateDocumentNumber } from './document-numbering.service';
import { getCompanyHeader, getPrintCustomer } from './company-header.service';
import { applyStockMovement, lockBalancesInOrder, releaseReservedStock } from './inventory.service';
import { logStatusChange } from './sale-order.service';
import { assertWarehouseTypeAllowsTransaction } from './warehouse.service';
import { createPickTask } from './warehouse-ops.service';

function notDeleted() {
  return isNull(deliveries.deletedAt);
}

const MONEY = 2;
const QTY = 4;
const round2 = (value: number) => Math.round(value * 100) / 100;

export async function listDeliveries(tenantId: string, query: DeliveryListQuery) {
  const conditions = [eq(deliveries.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(
      or(
        ilike(deliveries.deliveryNumber, `%${query.search}%`),
        ilike(deliveries.trackingNumber, `%${query.search}%`),
        ilike(customers.customerName, `%${query.search}%`),
      )!,
    );
  }
  if (query.status) conditions.push(eq(deliveries.status, query.status));
  if (query.saleOrderId) conditions.push(eq(deliveries.saleOrderId, query.saleOrderId));
  if (query.customerId) conditions.push(eq(saleOrders.customerId, query.customerId));
  if (query.warehouseId) conditions.push(eq(deliveries.warehouseId, query.warehouseId));
  if (query.dateFrom) conditions.push(gte(deliveries.deliveryDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(deliveries.deliveryDate, query.dateTo));
  const where = and(...conditions);

  const sortColumn = {
    deliveryNumber: deliveries.deliveryNumber,
    deliveryDate: deliveries.deliveryDate,
    status: deliveries.status,
    createdAt: deliveries.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: deliveries.id,
        deliveryNumber: deliveries.deliveryNumber,
        deliveryDate: deliveries.deliveryDate,
        saleOrderId: deliveries.saleOrderId,
        orderNumber: saleOrders.orderNumber,
        customerId: saleOrders.customerId,
        customerName: customers.customerName,
        warehouseId: deliveries.warehouseId,
        warehouseName: warehouses.name,
        trackingNumber: deliveries.trackingNumber,
        status: deliveries.status,
        totalDeliveredQuantity: deliveries.totalDeliveredQuantity,
        totalValue: deliveries.totalValue,
        postedAt: deliveries.postedAt,
        createdAt: deliveries.createdAt,
      })
      .from(deliveries)
      .innerJoin(saleOrders, eq(saleOrders.id, deliveries.saleOrderId))
      .innerJoin(customers, eq(customers.id, saleOrders.customerId))
      .innerJoin(warehouses, eq(warehouses.id, deliveries.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(deliveries)
      .innerJoin(saleOrders, eq(saleOrders.id, deliveries.saleOrderId))
      .where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getDeliveryById(tenantId: string, id: string) {
  const [delivery] = await db
    .select({
      id: deliveries.id,
      tenantId: deliveries.tenantId,
      deliveryNumber: deliveries.deliveryNumber,
      deliveryDate: deliveries.deliveryDate,
      deliveryTypeId: deliveries.deliveryTypeId,
      saleOrderId: deliveries.saleOrderId,
      orderNumber: saleOrders.orderNumber,
      customerId: saleOrders.customerId,
      warehouseId: deliveries.warehouseId,
      warehouseName: warehouses.name,
      warehouseAddressLine1: warehouses.addressLine1,
      warehouseCity: warehouses.city,
      warehouseState: warehouses.state,
      warehousePostalCode: warehouses.postalCode,
      dispatchedById: deliveries.dispatchedById,
      transporterId: deliveries.transporterId,
      transporterName: transporters.name,
      vehicleId: deliveries.vehicleId,
      vehicleNumber: vehicles.vehicleNumber,
      driverId: deliveries.driverId,
      driverName: drivers.name,
      trackingNumber: deliveries.trackingNumber,
      shippingAddress: deliveries.shippingAddress,
      receivedByName: deliveries.receivedByName,
      remarks: deliveries.remarks,
      status: deliveries.status,
      postedAt: deliveries.postedAt,
      totalDeliveredQuantity: deliveries.totalDeliveredQuantity,
      totalValue: deliveries.totalValue,
      createdAt: deliveries.createdAt,
    })
    .from(deliveries)
    .innerJoin(saleOrders, eq(saleOrders.id, deliveries.saleOrderId))
    .innerJoin(warehouses, eq(warehouses.id, deliveries.warehouseId))
    .leftJoin(transporters, eq(transporters.id, deliveries.transporterId))
    .leftJoin(vehicles, eq(vehicles.id, deliveries.vehicleId))
    .leftJoin(drivers, eq(drivers.id, deliveries.driverId))
    .where(and(eq(deliveries.id, id), eq(deliveries.tenantId, tenantId), notDeleted()));
  if (!delivery) throw new NotFoundError('Delivery');

  const items = await db
    .select({
      id: deliveryItems.id,
      lineNumber: deliveryItems.lineNumber,
      saleOrderItemId: deliveryItems.saleOrderItemId,
      productId: deliveryItems.productId,
      productName: products.productName,
      sku: products.sku,
      deliveredQuantity: deliveryItems.deliveredQuantity,
      unitRate: deliveryItems.unitRate,
      lineValue: deliveryItems.lineValue,
      returnedQuantity: deliveryItems.returnedQuantity,
      batchNumber: deliveryItems.batchNumber,
      serialNumbers: deliveryItems.serialNumbers,
      remarks: deliveryItems.remarks,
    })
    .from(deliveryItems)
    .innerJoin(products, eq(products.id, deliveryItems.productId))
    .where(and(eq(deliveryItems.deliveryId, id), eq(deliveryItems.tenantId, tenantId)))
    .orderBy(asc(deliveryItems.lineNumber));

  const [customer, company] = await Promise.all([getPrintCustomer(delivery.customerId), getCompanyHeader(tenantId)]);

  return { ...delivery, items, customer, company };
}

/** Outstanding lines for a sale order — the starting point for building a Delivery. */
export async function getDeliverableLines(tenantId: string, saleOrderId: string) {
  const lines = await db
    .select()
    .from(saleOrderItems)
    .where(and(eq(saleOrderItems.saleOrderId, saleOrderId), eq(saleOrderItems.tenantId, tenantId)))
    .orderBy(asc(saleOrderItems.lineNumber));

  return lines
    .map((line) => ({ ...line, pendingQuantity: Number(line.quantity) - Number(line.dispatchedQuantity) }))
    .filter((line) => line.pendingQuantity > 0);
}

/**
 * Creates AND posts a Delivery in one atomic transaction — the structural
 * mirror of createAndPostGrn, reversed direction (shipping vs receiving),
 * and what replaces the old bare dispatchSaleOrder action:
 *
 *   BEGIN
 *     validate the order is dispatchable and lines belong to it
 *     validate delivered <= pending
 *     lock sale order lines, then stock balances — same global lock order
 *       discipline GRN uses, so concurrent posts queue instead of deadlocking
 *     allocate delivery number (rolls back with the tx, so no gaps)
 *     insert delivery header + items
 *     applyStockMovement() per line  → immutable ledger + balance
 *     release exactly the reservation each line fulfils
 *     create a pick task per line
 *     advance dispatched/reserved quantities → recompute order status
 *   COMMIT
 */
export async function createAndPostDelivery(tenantId: string, input: CreateDeliveryInput, userId: string) {
  const order = await db.query.saleOrders.findFirst({
    where: and(eq(saleOrders.id, input.saleOrderId), eq(saleOrders.tenantId, tenantId), isNull(saleOrders.deletedAt)),
  });
  if (!order) throw new NotFoundError('Sale order');
  if (!(SALE_ORDER_DISPATCHABLE_STATUSES as readonly string[]).includes(order.status)) {
    throw new ConflictError(`A sale order in status ${order.status} has nothing to deliver`);
  }

  // Fast-fail outside the transaction for a good error message and a short
  // lock window. NOT authoritative — the binding check runs against locked
  // rows inside the transaction below, because two concurrent deliveries
  // could each pass this one.
  const previewLines = await db
    .select()
    .from(saleOrderItems)
    .where(and(eq(saleOrderItems.saleOrderId, order.id), eq(saleOrderItems.tenantId, tenantId)));
  const previewById = new Map(previewLines.map((line) => [line.id, line]));

  for (const item of input.items) {
    const soLine = previewById.get(item.saleOrderItemId);
    if (!soLine) throw new ConflictError('A delivered line does not belong to this sale order');
    if (soLine.productId !== item.productId) {
      throw new ConflictError('A delivered line does not match the product ordered on that sale order line');
    }
    const pending = Number(soLine.quantity) - Number(soLine.dispatchedQuantity);
    if (item.deliveredQuantity > pending) {
      throw new ConflictError(`Cannot deliver ${item.deliveredQuantity} — only ${pending} remain outstanding on this sale order line`);
    }
  }

  return db.transaction(async (tx) => {
    // Global lock order: sale order lines first (ordered by id), then stock
    // balances (ordered by productId) — mirrors GRN's own discipline exactly.
    const lockedLines = await tx
      .select()
      .from(saleOrderItems)
      .where(and(eq(saleOrderItems.saleOrderId, order.id), eq(saleOrderItems.tenantId, tenantId)))
      .orderBy(asc(saleOrderItems.id))
      .for('update');

    const soLineById = new Map(lockedLines.map((line) => [line.id, line]));

    // Authoritative re-validation against the locked values.
    for (const item of input.items) {
      const soLine = soLineById.get(item.saleOrderItemId);
      if (!soLine) throw new ConflictError('A delivered line does not belong to this sale order');
      if (soLine.productId !== item.productId) {
        throw new ConflictError('A delivered line does not match the product ordered on that sale order line');
      }
      const pending = Number(soLine.quantity) - Number(soLine.dispatchedQuantity);
      if (item.deliveredQuantity > pending) {
        throw new ConflictError(`Cannot deliver ${item.deliveredQuantity} — only ${pending} remain outstanding on this sale order line`);
      }
    }

    await lockBalancesInOrder(
      tx,
      tenantId,
      input.items.map((item) => {
        const soLine = soLineById.get(item.saleOrderItemId)!;
        return { productId: item.productId, warehouseId: soLine.warehouseId ?? input.warehouseId };
      }),
    );

    const targetWarehouse = await tx.query.warehouses.findFirst({
      where: and(eq(warehouses.id, input.warehouseId), eq(warehouses.tenantId, tenantId)),
    });
    if (!targetWarehouse) throw new NotFoundError('Warehouse');
    assertWarehouseTypeAllowsTransaction(targetWarehouse.warehouseType, 'SALES_ISSUE');

    const deliveryNumber = await allocateDocumentNumber(tx, tenantId, 'DELIVERY');

    const totals = input.items.reduce(
      (acc, item) => ({ delivered: acc.delivered + item.deliveredQuantity, value: acc.value + round2(item.deliveredQuantity * item.unitRate) }),
      { delivered: 0, value: 0 },
    );

    const [delivery] = await tx
      .insert(deliveries)
      .values({
        tenantId,
        deliveryNumber,
        deliveryDate: input.deliveryDate,
        saleOrderId: order.id,
        warehouseId: input.warehouseId,
        deliveryTypeId: input.deliveryTypeId,
        dispatchedById: userId,
        transporterId: input.transporterId,
        vehicleId: input.vehicleId,
        driverId: input.driverId,
        trackingNumber: input.trackingNumber,
        docketNumber: input.docketNumber,
        ewayBillNumber: input.ewayBillNumber,
        qcReportDate: input.qcReportDate || undefined,
        qcVerifiedBy: input.qcVerifiedBy,
        shippingAddress: input.shippingAddress,
        receivedByName: input.receivedByName,
        remarks: input.remarks,
        status: 'POSTED',
        postedAt: new Date(),
        postedBy: userId,
        totalDeliveredQuantity: totals.delivered.toFixed(QTY),
        totalValue: totals.value.toFixed(MONEY),
        createdBy: userId,
      })
      .returning();

    if (!delivery) throw new Error('Failed to create delivery');

    await tx.insert(deliveryItems).values(
      input.items.map((item, index) => ({
        tenantId,
        deliveryId: delivery.id,
        lineNumber: index + 1,
        saleOrderItemId: item.saleOrderItemId,
        productId: item.productId,
        deliveredQuantity: item.deliveredQuantity.toFixed(QTY),
        unitRate: item.unitRate.toFixed(MONEY),
        lineValue: round2(item.deliveredQuantity * item.unitRate).toFixed(MONEY),
        batchNumber: item.batchNumber,
        serialNumbers: item.serialNumbers,
        remarks: item.remarks,
      })),
    );

    for (const item of input.items) {
      const soLine = soLineById.get(item.saleOrderItemId)!;
      const warehouseId = soLine.warehouseId ?? input.warehouseId;

      await applyStockMovement(tx, {
        tenantId,
        productId: item.productId,
        warehouseId,
        txnType: 'SALES_ISSUE',
        txnDate: input.deliveryDate,
        outQuantity: item.deliveredQuantity,
        referenceType: 'DELIVERY',
        referenceId: delivery.id,
        referenceNumber: deliveryNumber,
        createdBy: userId,
      });

      // Release exactly the reservation this delivery fulfils — never more than what's still held.
      const stillReserved = Number(soLine.reservedQuantity);
      const toRelease = Math.min(stillReserved, item.deliveredQuantity);
      if (toRelease > 0) {
        await releaseReservedStock(tx, { tenantId, productId: item.productId, warehouseId, quantity: toRelease, referenceType: 'SALE_ORDER', referenceId: order.id });
      }

      await createPickTask(tx, {
        tenantId,
        warehouseId,
        sourceDocType: 'SALE_ORDER',
        sourceDocId: order.id,
        sourceDocNumber: order.orderNumber,
        productId: item.productId,
        requestedQuantity: item.deliveredQuantity,
        createdBy: userId,
      });

      // Relative increments/decrements done in Postgres under the row lock —
      // never a JS read-modify-write, which two concurrent deliveries against
      // the same line would race.
      await tx
        .update(saleOrderItems)
        .set({
          dispatchedQuantity: sql`${saleOrderItems.dispatchedQuantity} + ${item.deliveredQuantity.toFixed(QTY)}`,
          reservedQuantity: sql`GREATEST(0, ${saleOrderItems.reservedQuantity} - ${toRelease.toFixed(QTY)})`,
          updatedAt: new Date(),
        })
        .where(and(eq(saleOrderItems.id, soLine.id), eq(saleOrderItems.tenantId, tenantId)));
    }

    // Re-read the post-increment values rather than trusting the pre-update snapshot.
    const allLines = await tx
      .select({ quantity: saleOrderItems.quantity, dispatchedQuantity: saleOrderItems.dispatchedQuantity })
      .from(saleOrderItems)
      .where(and(eq(saleOrderItems.saleOrderId, order.id), eq(saleOrderItems.tenantId, tenantId)));
    const fullyDispatched = allLines.every((line) => Number(line.dispatchedQuantity) >= Number(line.quantity));

    const [updatedOrder] = await tx
      .update(saleOrders)
      .set({ status: fullyDispatched ? 'FULFILLED' : 'PARTIALLY_FULFILLED', updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(saleOrders.id, order.id), eq(saleOrders.tenantId, tenantId)))
      .returning();

    await logStatusChange(tx, tenantId, order.id, order.status, updatedOrder!.status, userId);
    return { delivery, saleOrder: updatedOrder! };
  });
}
