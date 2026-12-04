import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { DeliveryPlanBoardQuery, SaveDeliveryPlanInput } from '@pon/shared';
import { customers, db, products, saleOrderDeliverySchedules, saleOrderItems, saleOrders, stockBalances, uoms, warehouses } from '../db';
import { ConflictError } from '@/lib/http';
import { getSaleOrderById } from './sale-order.service';
import { getWarehouseScope } from './warehouse-scope.service';

/*
 * Delivery plan: several delivery lots (date, quantity, address) per sale
 * order line. A plan only — deliveries post exactly as before. A lot's
 * progress comes from the line's dispatched quantity, earliest lot first.
 */

const OPEN_STATUSES = ['CONFIRMED', 'PARTIALLY_FULFILLED'] as const;
const num = (v: unknown) => Number(v ?? 0);
const qty = (v: number) => Math.round(v * 10000) / 10000;

interface Lot {
  id: string;
  saleOrderItemId: string;
  scheduleDate: string;
  quantity: string;
  deliveryAddress: string | null;
  remarks: string | null;
}

/** Splits each line's dispatched quantity over its lots by date. */
function allocate<T extends Lot>(lots: T[], dispatchedByItem: Map<string, number>) {
  const left = new Map(dispatchedByItem);
  return [...lots]
    .sort((a, b) => a.scheduleDate.localeCompare(b.scheduleDate))
    .map((lot) => {
      const have = left.get(lot.saleOrderItemId) ?? 0;
      const delivered = Math.min(have, num(lot.quantity));
      left.set(lot.saleOrderItemId, have - delivered);
      const pending = qty(num(lot.quantity) - delivered);
      return { ...lot, deliveredQuantity: qty(delivered), pendingQuantity: pending, status: pending <= 0 ? 'DELIVERED' : delivered > 0 ? 'PARTIAL' : 'PENDING' };
    });
}

export async function getDeliveryPlan(tenantId: string, saleOrderId: string) {
  const order = await getSaleOrderById(tenantId, saleOrderId);
  const [items, lots] = await Promise.all([
    db
      .select({
        id: saleOrderItems.id,
        lineNumber: saleOrderItems.lineNumber,
        productId: saleOrderItems.productId,
        productName: products.productName,
        sku: products.sku,
        uom: uoms.code,
        quantity: saleOrderItems.quantity,
        dispatchedQuantity: saleOrderItems.dispatchedQuantity,
      })
      .from(saleOrderItems)
      .innerJoin(products, eq(products.id, saleOrderItems.productId))
      .leftJoin(uoms, eq(uoms.id, saleOrderItems.uomId))
      .where(and(eq(saleOrderItems.tenantId, tenantId), eq(saleOrderItems.saleOrderId, saleOrderId)))
      .orderBy(asc(saleOrderItems.lineNumber)),
    db
      .select()
      .from(saleOrderDeliverySchedules)
      .where(and(eq(saleOrderDeliverySchedules.tenantId, tenantId), eq(saleOrderDeliverySchedules.saleOrderId, saleOrderId)))
      .orderBy(asc(saleOrderDeliverySchedules.scheduleDate), asc(saleOrderDeliverySchedules.lineNumber)),
  ]);

  const dispatched = new Map(items.map((i) => [i.id, num(i.dispatchedQuantity)]));
  const allocated = allocate(lots, dispatched);
  const planned = new Map<string, number>();
  for (const l of lots) planned.set(l.saleOrderItemId, (planned.get(l.saleOrderItemId) ?? 0) + num(l.quantity));

  return {
    order: { id: order.id, orderNumber: order.orderNumber, status: order.status, shippingAddress: order.shippingAddress, expectedDeliveryDate: order.expectedDeliveryDate },
    items: items.map((i) => ({
      ...i,
      plannedQuantity: qty(planned.get(i.id) ?? 0),
      unplannedQuantity: qty(Math.max(0, num(i.quantity) - (planned.get(i.id) ?? 0))),
    })),
    lots: allocated.map((l) => ({
      id: l.id,
      saleOrderItemId: l.saleOrderItemId,
      scheduleDate: l.scheduleDate,
      quantity: num(l.quantity),
      deliveryAddress: l.deliveryAddress,
      remarks: l.remarks,
      deliveredQuantity: l.deliveredQuantity,
      pendingQuantity: l.pendingQuantity,
      status: l.status,
    })),
  };
}

/** Replaces the order's plan with the rows given. Lots already delivered are re-derived, so nothing is lost. */
export async function saveDeliveryPlan(tenantId: string, saleOrderId: string, input: SaveDeliveryPlanInput, userId: string) {
  const order = await getSaleOrderById(tenantId, saleOrderId);
  if (order.status === 'CANCELLED') throw new ConflictError('A cancelled order has no delivery plan');

  const items = await db
    .select({ id: saleOrderItems.id, quantity: saleOrderItems.quantity, lineNumber: saleOrderItems.lineNumber })
    .from(saleOrderItems)
    .where(and(eq(saleOrderItems.tenantId, tenantId), eq(saleOrderItems.saleOrderId, saleOrderId)));
  const byId = new Map(items.map((i) => [i.id, i]));
  const totals = new Map<string, number>();
  for (const r of input.rows) {
    const item = byId.get(r.saleOrderItemId);
    if (!item) throw new ConflictError('A plan row refers to an item that is not on this order');
    totals.set(r.saleOrderItemId, (totals.get(r.saleOrderItemId) ?? 0) + r.quantity);
  }
  for (const [itemId, total] of totals) {
    const item = byId.get(itemId)!;
    if (total - num(item.quantity) > 0.0001) {
      throw new ConflictError(`Line ${item.lineNumber}: planned ${qty(total)} is more than the ordered ${qty(num(item.quantity))}`);
    }
  }

  await db.transaction(async (tx) => {
    await tx.delete(saleOrderDeliverySchedules).where(and(eq(saleOrderDeliverySchedules.tenantId, tenantId), eq(saleOrderDeliverySchedules.saleOrderId, saleOrderId)));
    if (input.rows.length) {
      await tx.insert(saleOrderDeliverySchedules).values(
        input.rows.map((r, i) => ({
          tenantId,
          saleOrderId,
          saleOrderItemId: r.saleOrderItemId,
          lineNumber: i + 1,
          scheduleDate: r.scheduleDate,
          quantity: String(r.quantity),
          deliveryAddress: r.deliveryAddress ?? null,
          remarks: r.remarks ?? null,
          createdBy: userId,
        })),
      );
    }
  });
  return getDeliveryPlan(tenantId, saleOrderId);
}

/**
 * Everything still to dispatch on open orders, by due date: planned lots
 * plus any ordered quantity not yet planned (due on the order's expected
 * delivery date). With stock in hand at the line's warehouse.
 */
export async function deliveryPlanBoard(tenantId: string, q: DeliveryPlanBoardQuery) {
  const scope = getWarehouseScope();
  const conditions = [eq(saleOrders.tenantId, tenantId), isNull(saleOrders.deletedAt), inArray(saleOrders.status, [...OPEN_STATUSES])];
  if (!scope.unrestricted) conditions.push(inArray(saleOrders.warehouseId, scope.warehouseIds.length ? scope.warehouseIds : ['00000000-0000-0000-0000-000000000000']));
  if (q.customerId) conditions.push(eq(saleOrders.customerId, q.customerId));
  if (q.warehouseId) conditions.push(eq(saleOrders.warehouseId, q.warehouseId));

  const lines = await db
    .select({
      saleOrderId: saleOrders.id,
      orderNumber: saleOrders.orderNumber,
      orderDate: saleOrders.orderDate,
      expectedDeliveryDate: saleOrders.expectedDeliveryDate,
      shippingAddress: saleOrders.shippingAddress,
      customerId: saleOrders.customerId,
      customerName: customers.customerName,
      orderWarehouseId: saleOrders.warehouseId,
      itemId: saleOrderItems.id,
      itemWarehouseId: saleOrderItems.warehouseId,
      productId: saleOrderItems.productId,
      productName: products.productName,
      sku: products.sku,
      uom: uoms.code,
      ordered: saleOrderItems.quantity,
      dispatched: saleOrderItems.dispatchedQuantity,
    })
    .from(saleOrderItems)
    .innerJoin(saleOrders, eq(saleOrders.id, saleOrderItems.saleOrderId))
    .innerJoin(customers, eq(customers.id, saleOrders.customerId))
    .innerJoin(products, eq(products.id, saleOrderItems.productId))
    .leftJoin(uoms, eq(uoms.id, saleOrderItems.uomId))
    .where(and(...conditions))
    .limit(5000);
  if (lines.length === 0) return emptyBoard();

  const itemIds = lines.map((l) => l.itemId);
  const productIds = [...new Set(lines.map((l) => l.productId))];
  const [lots, stock, whs] = await Promise.all([
    db.select().from(saleOrderDeliverySchedules).where(and(eq(saleOrderDeliverySchedules.tenantId, tenantId), inArray(saleOrderDeliverySchedules.saleOrderItemId, itemIds))),
    db
      .select({ productId: stockBalances.productId, warehouseId: stockBalances.warehouseId, quantity: stockBalances.quantity, reserved: stockBalances.reservedQuantity })
      .from(stockBalances)
      .where(and(eq(stockBalances.tenantId, tenantId), inArray(stockBalances.productId, productIds))),
    db.select({ id: warehouses.id, name: warehouses.name }).from(warehouses).where(eq(warehouses.tenantId, tenantId)),
  ]);
  const stockAt = new Map(stock.map((s) => [`${s.productId}:${s.warehouseId}`, num(s.quantity)]));
  const whName = new Map(whs.map((w) => [w.id, w.name]));

  const dispatched = new Map(lines.map((l) => [l.itemId, num(l.dispatched)]));
  const lotsAllocated = allocate(lots, dispatched);
  const plannedByItem = new Map<string, number>();
  for (const l of lots) plannedByItem.set(l.saleOrderItemId, (plannedByItem.get(l.saleOrderItemId) ?? 0) + num(l.quantity));
  const lineById = new Map(lines.map((l) => [l.itemId, l]));

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const rows: Array<Record<string, unknown> & { dueDate: string; pendingQuantity: number }> = [];
  const push = (line: (typeof lines)[number], dueDate: string, pending: number, extra: { scheduleId: string | null; planned: boolean; address: string | null; remarks: string | null; deliveredQuantity: number; lotQuantity: number }) => {
    const warehouseId = line.itemWarehouseId ?? line.orderWarehouseId;
    rows.push({
      ...extra,
      saleOrderId: line.saleOrderId,
      saleOrderItemId: line.itemId,
      orderNumber: line.orderNumber,
      customerId: line.customerId,
      customerName: line.customerName,
      productId: line.productId,
      productName: line.productName,
      sku: line.sku,
      uom: line.uom,
      warehouseId,
      warehouseName: whName.get(warehouseId) ?? null,
      inStock: qty(stockAt.get(`${line.productId}:${warehouseId}`) ?? 0),
      dueDate,
      pendingQuantity: qty(pending),
      address: extra.address ?? line.shippingAddress,
    });
  };

  for (const lot of lotsAllocated) {
    if (lot.pendingQuantity <= 0) continue;
    const line = lineById.get(lot.saleOrderItemId);
    if (!line) continue;
    push(line, lot.scheduleDate, lot.pendingQuantity, { scheduleId: lot.id, planned: true, address: lot.deliveryAddress, remarks: lot.remarks, deliveredQuantity: lot.deliveredQuantity, lotQuantity: num(lot.quantity) });
  }
  for (const line of lines) {
    const ordered = num(line.ordered);
    const covered = Math.max(plannedByItem.get(line.itemId) ?? 0, num(line.dispatched));
    const rest = qty(ordered - covered);
    if (rest <= 0) continue;
    push(line, line.expectedDeliveryDate ?? line.orderDate, rest, { scheduleId: null, planned: false, address: null, remarks: null, deliveredQuantity: 0, lotQuantity: rest });
  }

  const term = q.search?.toLowerCase();
  const filtered = rows
    .filter((r) => !q.to || r.dueDate <= q.to)
    .filter((r) => !term || [r.orderNumber, r.customerName, r.productName, r.sku].some((v) => String(v ?? '').toLowerCase().includes(term)))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || String(a.orderNumber).localeCompare(String(b.orderNumber)));

  const weekEnd = new Date(`${today}T00:00:00Z`);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
  const week = weekEnd.toISOString().slice(0, 10);
  return {
    today,
    rows: filtered,
    summary: {
      overdue: filtered.filter((r) => r.dueDate < today).length,
      today: filtered.filter((r) => r.dueDate === today).length,
      thisWeek: filtered.filter((r) => r.dueDate > today && r.dueDate <= week).length,
      later: filtered.filter((r) => r.dueDate > week).length,
      unplanned: filtered.filter((r) => !r.planned).length,
      shortOfStock: filtered.filter((r) => num(r.inStock) < r.pendingQuantity).length,
    },
  };
}

function emptyBoard() {
  return {
    today: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    rows: [],
    summary: { overdue: 0, today: 0, thisWeek: 0, later: 0, unplanned: 0, shortOfStock: 0 },
  };
}
