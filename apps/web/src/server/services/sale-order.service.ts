import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, or } from 'drizzle-orm';
import {
  PERMISSIONS,
  SALE_ORDER_DISPATCHABLE_STATUSES,
  SALE_ORDER_EDITABLE_STATUSES,
  type ApproveSaleOrderInput,
  type ConvertSalesQuotationInput,
  type CreateSaleOrderInput,
  type DispatchSaleOrderInput,
  type SaleOrderListQuery,
  type UpdateSaleOrderInput,
} from '@pon/shared';
import {
  customerDivisions,
  customers,
  db,
  products,
  quotations,
  saleOrderApprovals,
  saleOrderItems,
  saleOrders,
  saleOrderStatusHistory,
  warehouses,
} from '../db';
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/http';
import { hasPermission } from '../middleware/require-permission';
import { allocateDocumentNumber } from './document-numbering.service';
import { applyStockMovement, lockBalancesInOrder, NegativeStockError, releaseReservedStock, reserveStock } from './inventory.service';
import { getSalesQuotationById } from './sales-quotation.service';
import { recalculateSalesTotals } from './sales-calc.service';
import { assertSalesLinesValid, assertSalesReferencesValid } from './sales-validation.service';
import { createPickTask } from './warehouse-ops.service';
import { assertWarehouseTypeAllowsTransaction } from './warehouse.service';
import { assertWarehouseInScope, getWarehouseScope } from './warehouse-scope.service';
import type { DbLike } from './number-series.service';

function notDeleted() {
  return isNull(saleOrders.deletedAt);
}

const MONEY = 2;
const QTY = 4;

/**
 * Same two-tier shape as purchase-order.service.ts's requiredApprovalLevels,
 * but starting at 0 — a Sale Order genuinely has a "no approval needed" path
 * ("Pending Approval (if required)" per spec §7), unlike a Purchase Order
 * which always requires at least one level today.
 */
export function requiredApprovalLevels(grandTotal: number): number {
  if (grandTotal > 500_000) return 2;
  if (grandTotal >= 50_000) return 1;
  return 0;
}

async function logStatusChange(
  tx: DbLike,
  tenantId: string,
  saleOrderId: string,
  fromStatus: string | null,
  toStatus: string,
  changedBy: string,
  remarks?: string,
): Promise<void> {
  await tx.insert(saleOrderStatusHistory).values({ tenantId, saleOrderId, fromStatus, toStatus, changedBy, remarks });
}

export async function listSaleOrders(tenantId: string, query: SaleOrderListQuery) {
  const conditions = [eq(saleOrders.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(or(ilike(saleOrders.orderNumber, `%${query.search}%`), ilike(customers.customerName, `%${query.search}%`))!);
  }
  if (query.status) conditions.push(eq(saleOrders.status, query.status));
  if (query.customerId) conditions.push(eq(saleOrders.customerId, query.customerId));
  if (query.warehouseId) conditions.push(eq(saleOrders.warehouseId, query.warehouseId));
  if (query.dateFrom) conditions.push(gte(saleOrders.orderDate, query.dateFrom));
  if (query.dateTo) conditions.push(lte(saleOrders.orderDate, query.dateTo));

  const scope = getWarehouseScope();
  if (!scope.unrestricted) conditions.push(inArray(saleOrders.warehouseId, scope.warehouseIds));
  const where = and(...conditions);

  const sortColumn = {
    orderNumber: saleOrders.orderNumber,
    orderDate: saleOrders.orderDate,
    grandTotal: saleOrders.grandTotal,
    status: saleOrders.status,
    createdAt: saleOrders.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: saleOrders.id,
        orderNumber: saleOrders.orderNumber,
        orderDate: saleOrders.orderDate,
        expectedDeliveryDate: saleOrders.expectedDeliveryDate,
        customerId: saleOrders.customerId,
        customerName: customers.customerName,
        warehouseId: saleOrders.warehouseId,
        warehouseName: warehouses.name,
        grandTotal: saleOrders.grandTotal,
        status: saleOrders.status,
        createdAt: saleOrders.createdAt,
      })
      .from(saleOrders)
      .innerJoin(customers, eq(customers.id, saleOrders.customerId))
      .innerJoin(warehouses, eq(warehouses.id, saleOrders.warehouseId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(saleOrders).innerJoin(customers, eq(customers.id, saleOrders.customerId)).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getSaleOrderById(tenantId: string, id: string) {
  const order = await db.query.saleOrders.findFirst({
    where: and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId), notDeleted()),
  });
  if (!order) throw new NotFoundError('Sale order');
  assertWarehouseInScope(order.warehouseId);

  const [items, approvals, statusHistory] = await Promise.all([
    db
      .select({
        id: saleOrderItems.id,
        lineNumber: saleOrderItems.lineNumber,
        productId: saleOrderItems.productId,
        productName: products.productName,
        sku: products.sku,
        description: saleOrderItems.description,
        warehouseId: saleOrderItems.warehouseId,
        quantity: saleOrderItems.quantity,
        uomId: saleOrderItems.uomId,
        unitRate: saleOrderItems.unitRate,
        discountPercent: saleOrderItems.discountPercent,
        discountAmount: saleOrderItems.discountAmount,
        taxGroupId: saleOrderItems.taxGroupId,
        taxPercent: saleOrderItems.taxPercent,
        taxAmount: saleOrderItems.taxAmount,
        lineTotal: saleOrderItems.lineTotal,
        reservedQuantity: saleOrderItems.reservedQuantity,
        dispatchedQuantity: saleOrderItems.dispatchedQuantity,
        isBackordered: saleOrderItems.isBackordered,
      })
      .from(saleOrderItems)
      .innerJoin(products, eq(products.id, saleOrderItems.productId))
      .where(and(eq(saleOrderItems.saleOrderId, id), eq(saleOrderItems.tenantId, tenantId)))
      .orderBy(asc(saleOrderItems.lineNumber)),
    db
      .select()
      .from(saleOrderApprovals)
      .where(and(eq(saleOrderApprovals.saleOrderId, id), eq(saleOrderApprovals.tenantId, tenantId)))
      .orderBy(asc(saleOrderApprovals.decidedAt)),
    db
      .select()
      .from(saleOrderStatusHistory)
      .where(and(eq(saleOrderStatusHistory.saleOrderId, id), eq(saleOrderStatusHistory.tenantId, tenantId)))
      .orderBy(asc(saleOrderStatusHistory.changedAt)),
  ]);

  return { ...order, items, approvals, statusHistory };
}

export async function createSaleOrder(tenantId: string, input: CreateSaleOrderInput, createdBy: string) {
  assertWarehouseInScope(input.warehouseId);
  await assertSalesReferencesValid(tenantId, input);
  await assertSalesLinesValid(tenantId, input.items);
  await assertLineRatesAllowed(tenantId, input.items);
  for (const item of input.items) {
    if (item.warehouseId) assertWarehouseInScope(item.warehouseId);
  }

  const totals = recalculateSalesTotals(input.items, input.orderDiscountPercent, input.shippingCharge, input.otherCharges);
  const customer = await db.query.customers.findFirst({ where: eq(customers.id, input.customerId), columns: { customerCode: true } });
  const division = input.divisionId
    ? await db.query.customerDivisions.findFirst({ where: eq(customerDivisions.id, input.divisionId), columns: { divisionCode: true } })
    : null;

  return db.transaction(async (tx) => {
    const orderNumber = await allocateDocumentNumber(tx, tenantId, 'SALE_ORDER', {
      customerCode: customer?.customerCode,
      divisionCode: division?.divisionCode,
    });

    const [order] = await tx
      .insert(saleOrders)
      .values({
        tenantId,
        orderNumber,
        orderDate: input.orderDate,
        expectedDeliveryDate: input.expectedDeliveryDate,
        customerId: input.customerId,
        divisionId: input.divisionId,
        contactId: input.contactId,
        sourceQuotationId: input.sourceQuotationId,
        sourceOpportunityId: input.sourceOpportunityId,
        orderTypeId: input.orderTypeId,
        salesTeamId: input.salesTeamId,
        territoryId: input.territoryId,
        currencyId: input.currencyId,
        paymentTermId: input.paymentTermId,
        warehouseId: input.warehouseId,
        billingAddress: input.billingAddress,
        shippingAddress: input.shippingAddress,
        subtotal: totals.subtotal.toFixed(MONEY),
        orderDiscountPercent: input.orderDiscountPercent.toFixed(MONEY),
        orderDiscountAmount: totals.orderDiscountAmount.toFixed(MONEY),
        taxAmount: totals.taxAmount.toFixed(MONEY),
        shippingCharge: totals.shippingCharge.toFixed(MONEY),
        otherCharges: totals.otherCharges.toFixed(MONEY),
        roundOff: totals.roundOff.toFixed(MONEY),
        grandTotal: totals.grandTotal.toFixed(MONEY),
        requiredApprovalLevels: requiredApprovalLevels(totals.grandTotal),
        status: 'DRAFT',
        allowBackorder: input.allowBackorder,
        remarks: input.remarks,
        createdBy,
      })
      .returning();
    if (!order) throw new Error('Failed to create sale order');

    await tx.insert(saleOrderItems).values(
      input.items.map((item, index) => ({
        tenantId,
        saleOrderId: order.id,
        lineNumber: index + 1,
        productId: item.productId,
        description: item.description,
        warehouseId: item.warehouseId,
        quantity: item.quantity.toFixed(QTY),
        uomId: item.uomId,
        unitRate: item.unitRate.toFixed(MONEY),
        discountPercent: (item.discountPercent ?? 0).toFixed(MONEY),
        discountAmount: totals.lines[index]!.discountAmount.toFixed(MONEY),
        taxGroupId: item.taxGroupId,
        taxPercent: (item.taxPercent ?? 0).toFixed(MONEY),
        taxAmount: totals.lines[index]!.taxAmount.toFixed(MONEY),
        lineTotal: totals.lines[index]!.lineTotal.toFixed(MONEY),
      })),
    );

    await logStatusChange(tx, tenantId, order.id, null, 'DRAFT', createdBy);
    return order;
  });
}

/**
 * Turns an accepted quotation into a draft Sale Order, carrying its terms
 * and lines across verbatim and recomputing every total from them
 * server-side — the two documents stay linked by an immutable id pair
 * (quotations.convertedToSaleOrderId / sale_orders.sourceQuotationId)
 * rather than dynamically, so a later edit to one never silently reshapes
 * the other.
 */
export async function convertQuotationToSaleOrder(
  tenantId: string,
  quotationId: string,
  input: ConvertSalesQuotationInput,
  userId: string,
) {
  assertWarehouseInScope(input.warehouseId);
  const quotation = await getSalesQuotationById(tenantId, quotationId);
  if (quotation.status === 'CONVERTED') throw new ConflictError('This quotation has already been converted to a sale order');
  if (quotation.items.length === 0) throw new ConflictError('This quotation has no lines to order');

  const orderItems = quotation.items.map((item) => ({
    productId: item.productId,
    description: item.description ?? undefined,
    quantity: Number(item.quantity),
    uomId: item.uomId ?? undefined,
    unitRate: Number(item.unitRate),
    discountPercent: Number(item.discountPercent),
    taxGroupId: item.taxGroupId ?? undefined,
    taxPercent: Number(item.taxPercent),
  }));
  const totals = recalculateSalesTotals(orderItems, Number(quotation.orderDiscountPercent), Number(quotation.shippingCharge), Number(quotation.otherCharges));

  return db.transaction(async (tx) => {
    const orderNumber = await allocateDocumentNumber(tx, tenantId, 'SALE_ORDER', {});

    const [order] = await tx
      .insert(saleOrders)
      .values({
        tenantId,
        orderNumber,
        orderDate: input.orderDate,
        expectedDeliveryDate: input.expectedDeliveryDate,
        customerId: quotation.customerId,
        divisionId: quotation.divisionId,
        contactId: quotation.contactId,
        sourceQuotationId: quotation.id,
        sourceOpportunityId: quotation.opportunityId,
        salesTeamId: quotation.salesTeamId,
        territoryId: quotation.territoryId,
        currencyId: quotation.currencyId,
        paymentTermId: quotation.paymentTermId,
        warehouseId: input.warehouseId,
        subtotal: totals.subtotal.toFixed(MONEY),
        orderDiscountPercent: quotation.orderDiscountPercent,
        orderDiscountAmount: totals.orderDiscountAmount.toFixed(MONEY),
        taxAmount: totals.taxAmount.toFixed(MONEY),
        shippingCharge: totals.shippingCharge.toFixed(MONEY),
        otherCharges: totals.otherCharges.toFixed(MONEY),
        roundOff: totals.roundOff.toFixed(MONEY),
        grandTotal: totals.grandTotal.toFixed(MONEY),
        requiredApprovalLevels: requiredApprovalLevels(totals.grandTotal),
        status: 'DRAFT',
        allowBackorder: input.allowBackorder,
        remarks: quotation.remarks,
        createdBy: userId,
      })
      .returning();
    if (!order) throw new Error('Failed to create sale order from quotation');

    await tx.insert(saleOrderItems).values(
      orderItems.map((item, index) => ({
        tenantId,
        saleOrderId: order.id,
        lineNumber: index + 1,
        productId: item.productId,
        description: item.description,
        quantity: item.quantity.toFixed(QTY),
        uomId: item.uomId,
        unitRate: item.unitRate.toFixed(MONEY),
        discountPercent: item.discountPercent.toFixed(MONEY),
        discountAmount: totals.lines[index]!.discountAmount.toFixed(MONEY),
        taxGroupId: item.taxGroupId,
        taxPercent: item.taxPercent.toFixed(MONEY),
        taxAmount: totals.lines[index]!.taxAmount.toFixed(MONEY),
        lineTotal: totals.lines[index]!.lineTotal.toFixed(MONEY),
      })),
    );

    await tx
      .update(quotations)
      .set({ status: 'CONVERTED', convertedToSaleOrderId: order.id, updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(quotations.id, quotationId), eq(quotations.tenantId, tenantId)));

    await logStatusChange(tx, tenantId, order.id, null, 'DRAFT', userId, `Converted from quotation ${quotation.quotationNumber}`);
    return order;
  });
}

export async function updateSaleOrder(tenantId: string, id: string, input: UpdateSaleOrderInput, updatedBy: string) {
  const existing = await getSaleOrderById(tenantId, id);
  if (!(SALE_ORDER_EDITABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`A sale order in status ${existing.status} can no longer be edited`);
  }
  await assertSalesReferencesValid(tenantId, { ...existing, ...input });
  if (input.items) {
    await assertSalesLinesValid(tenantId, input.items);
    await assertLineRatesAllowed(tenantId, input.items);
  }
  if (input.warehouseId) assertWarehouseInScope(input.warehouseId);
  for (const item of input.items ?? []) {
    if (item.warehouseId) assertWarehouseInScope(item.warehouseId);
  }

  return db.transaction(async (tx) => {
    const items = input.items;
    const totals = items
      ? recalculateSalesTotals(
          items,
          input.orderDiscountPercent ?? Number(existing.orderDiscountPercent),
          input.shippingCharge ?? Number(existing.shippingCharge),
          input.otherCharges ?? Number(existing.otherCharges),
        )
      : null;

    if (items && totals) {
      await tx.delete(saleOrderItems).where(and(eq(saleOrderItems.saleOrderId, id), eq(saleOrderItems.tenantId, tenantId)));
      await tx.insert(saleOrderItems).values(
        items.map((item, index) => ({
          tenantId,
          saleOrderId: id,
          lineNumber: index + 1,
          productId: item.productId,
          description: item.description,
          warehouseId: item.warehouseId,
          quantity: item.quantity.toFixed(QTY),
          uomId: item.uomId,
          unitRate: item.unitRate.toFixed(MONEY),
          discountPercent: (item.discountPercent ?? 0).toFixed(MONEY),
          discountAmount: totals.lines[index]!.discountAmount.toFixed(MONEY),
          taxGroupId: item.taxGroupId,
          taxPercent: (item.taxPercent ?? 0).toFixed(MONEY),
          taxAmount: totals.lines[index]!.taxAmount.toFixed(MONEY),
          lineTotal: totals.lines[index]!.lineTotal.toFixed(MONEY),
        })),
      );
    }

    const [updated] = await tx
      .update(saleOrders)
      .set({
        orderDate: input.orderDate,
        expectedDeliveryDate: input.expectedDeliveryDate,
        customerId: input.customerId,
        divisionId: input.divisionId,
        contactId: input.contactId,
        orderTypeId: input.orderTypeId,
        salesTeamId: input.salesTeamId,
        territoryId: input.territoryId,
        currencyId: input.currencyId,
        paymentTermId: input.paymentTermId,
        warehouseId: input.warehouseId,
        billingAddress: input.billingAddress,
        shippingAddress: input.shippingAddress,
        allowBackorder: input.allowBackorder,
        remarks: input.remarks,
        ...(totals
          ? {
              subtotal: totals.subtotal.toFixed(MONEY),
              orderDiscountPercent: (input.orderDiscountPercent ?? Number(existing.orderDiscountPercent)).toFixed(MONEY),
              orderDiscountAmount: totals.orderDiscountAmount.toFixed(MONEY),
              taxAmount: totals.taxAmount.toFixed(MONEY),
              shippingCharge: totals.shippingCharge.toFixed(MONEY),
              otherCharges: totals.otherCharges.toFixed(MONEY),
              roundOff: totals.roundOff.toFixed(MONEY),
              grandTotal: totals.grandTotal.toFixed(MONEY),
              requiredApprovalLevels: requiredApprovalLevels(totals.grandTotal),
            }
          : {}),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  });
}

/**
 * Reserves stock for every line, inside the caller's transaction. A line
 * short of available stock is blocked unless the header allows backorders,
 * in which case it's flagged and simply skipped — never silently dropped,
 * never silently reserved past what's actually available.
 */
async function reserveOrderStock(
  tx: DbLike,
  tenantId: string,
  order: { id: string; warehouseId: string; allowBackorder: boolean },
  items: Array<{ id: string; productId: string; warehouseId: string | null; quantity: string }>,
  ) {
  const keys = items.map((item) => ({ productId: item.productId, warehouseId: item.warehouseId ?? order.warehouseId }));
  await lockBalancesInOrder(tx, tenantId, keys);

  for (const item of items) {
    const warehouseId = item.warehouseId ?? order.warehouseId;
    const warehouse = await tx.query.warehouses.findFirst({ where: eq(warehouses.id, warehouseId) });
    if (!warehouse) throw new NotFoundError('Warehouse');
    assertWarehouseTypeAllowsTransaction(warehouse.warehouseType, 'SALES_ISSUE');

    try {
      await reserveStock(tx, {
        tenantId,
        productId: item.productId,
        warehouseId,
        quantity: Number(item.quantity),
        referenceType: 'SALE_ORDER',
        referenceId: order.id,
      });
      await tx.update(saleOrderItems).set({ reservedQuantity: item.quantity, isBackordered: false, updatedAt: new Date() }).where(eq(saleOrderItems.id, item.id));
    } catch (error) {
      if (!(error instanceof NegativeStockError)) throw error;
      if (!order.allowBackorder) throw error;
      await tx.update(saleOrderItems).set({ reservedQuantity: '0', isBackordered: true, updatedAt: new Date() }).where(eq(saleOrderItems.id, item.id));
    }
  }
}

/** Draft → (Pending Approval, if the value requires it) → Confirmed, reserving stock the moment it becomes Confirmed. */
export async function submitSaleOrder(tenantId: string, id: string, userId: string) {
  const existing = await getSaleOrderById(tenantId, id);
  if (existing.status !== 'DRAFT') {
    throw new ConflictError(`Only a draft sale order can be submitted (current status: ${existing.status})`);
  }

  return db.transaction(async (tx) => {
    if (existing.requiredApprovalLevels === 0) {
      await reserveOrderStock(tx, tenantId, existing, existing.items);
      const [updated] = await tx
        .update(saleOrders)
        .set({ status: 'CONFIRMED', confirmedAt: new Date(), updatedBy: userId, updatedAt: new Date() })
        .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId)))
        .returning();
      await logStatusChange(tx, tenantId, id, existing.status, 'CONFIRMED', userId);
      return { before: existing, after: updated! };
    }

    const [updated] = await tx
      .update(saleOrders)
      .set({ status: 'PENDING_APPROVAL', updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId)))
      .returning();
    await logStatusChange(tx, tenantId, id, existing.status, 'PENDING_APPROVAL', userId);
    return { before: existing, after: updated! };
  });
}

/** Records one approver's decision. A rejection returns the order to Draft; the final approval reserves stock and confirms it — never a single approver for a high-value order. */
export async function decideSaleOrder(tenantId: string, id: string, input: ApproveSaleOrderInput, approverId: string) {
  const existing = await getSaleOrderById(tenantId, id);
  if (existing.status !== 'PENDING_APPROVAL') {
    throw new ConflictError(`Only a sale order pending approval can be decided (current status: ${existing.status})`);
  }

  return db.transaction(async (tx) => {
    const level = existing.currentApprovalLevel + 1;
    await tx.insert(saleOrderApprovals).values({ tenantId, saleOrderId: id, approvalLevel: level, approverId, decision: input.decision, comments: input.comments });

    const rejected = input.decision === 'REJECTED';
    const fullyApproved = !rejected && level >= existing.requiredApprovalLevels;

    if (fullyApproved) {
      await reserveOrderStock(tx, tenantId, existing, existing.items);
    }

    const [updated] = await tx
      .update(saleOrders)
      .set({
        currentApprovalLevel: rejected ? 0 : level,
        status: rejected ? 'DRAFT' : fullyApproved ? 'CONFIRMED' : 'PENDING_APPROVAL',
        approvedAt: fullyApproved ? new Date() : null,
        confirmedAt: fullyApproved ? new Date() : null,
        updatedBy: approverId,
        updatedAt: new Date(),
      })
      .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId)))
      .returning();

    await logStatusChange(tx, tenantId, id, existing.status, updated!.status, approverId, input.comments);
    return { before: existing, after: updated! };
  });
}

/**
 * Ships against a Confirmed/Partially Fulfilled order: the actual on-hand
 * reduction (SALES_ISSUE) plus releasing exactly the reservation being
 * fulfilled, plus a real pick task — combined in one call, the same shape
 * Stock Transfer's own dispatch already uses.
 */
export async function dispatchSaleOrder(tenantId: string, id: string, input: DispatchSaleOrderInput, userId: string) {
  const existing = await getSaleOrderById(tenantId, id);
  if (!(SALE_ORDER_DISPATCHABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConflictError(`A sale order in status ${existing.status} has nothing to dispatch`);
  }

  const lineById = new Map(existing.items.map((item) => [item.id, item]));
  for (const line of input.items) {
    const item = lineById.get(line.saleOrderItemId);
    if (!item) throw new ConflictError('A dispatch line does not belong to this sale order');
    const pending = Number(item.quantity) - Number(item.dispatchedQuantity);
    if (line.dispatchQuantity > pending) {
      throw new ConflictError(`Cannot dispatch ${line.dispatchQuantity} — only ${pending} remain undispatched on that line`);
    }
  }
  const dispatching = input.items.filter((line) => line.dispatchQuantity > 0);
  if (dispatching.length === 0) throw new ConflictError('Enter a quantity on at least one line');

  return db.transaction(async (tx) => {
    await lockBalancesInOrder(
      tx,
      tenantId,
      dispatching.map((line) => {
        const item = lineById.get(line.saleOrderItemId)!;
        return { productId: item.productId, warehouseId: item.warehouseId ?? existing.warehouseId };
      }),
    );

    for (const line of dispatching) {
      const item = lineById.get(line.saleOrderItemId)!;
      const warehouseId = item.warehouseId ?? existing.warehouseId;
      const warehouse = await tx.query.warehouses.findFirst({ where: eq(warehouses.id, warehouseId) });
      if (!warehouse) throw new NotFoundError('Warehouse');
      assertWarehouseTypeAllowsTransaction(warehouse.warehouseType, 'SALES_ISSUE');

      await applyStockMovement(tx, {
        tenantId,
        productId: item.productId,
        warehouseId,
        txnType: 'SALES_ISSUE',
        txnDate: input.dispatchDate,
        outQuantity: line.dispatchQuantity,
        referenceType: 'SALE_ORDER',
        referenceId: existing.id,
        referenceNumber: existing.orderNumber,
        createdBy: userId,
      });

      // Release exactly the reservation this dispatch fulfils — never more than what's still held.
      const stillReserved = Number(item.reservedQuantity);
      const toRelease = Math.min(stillReserved, line.dispatchQuantity);
      if (toRelease > 0) {
        await releaseReservedStock(tx, { tenantId, productId: item.productId, warehouseId, quantity: toRelease, referenceType: 'SALE_ORDER', referenceId: existing.id });
      }

      await createPickTask(tx, {
        tenantId,
        warehouseId,
        sourceDocType: 'SALE_ORDER',
        sourceDocId: existing.id,
        sourceDocNumber: existing.orderNumber,
        productId: item.productId,
        requestedQuantity: line.dispatchQuantity,
        createdBy: userId,
      });

      await tx
        .update(saleOrderItems)
        .set({
          dispatchedQuantity: (Number(item.dispatchedQuantity) + line.dispatchQuantity).toFixed(QTY),
          reservedQuantity: Math.max(0, stillReserved - toRelease).toFixed(QTY),
          updatedAt: new Date(),
        })
        .where(and(eq(saleOrderItems.id, item.id), eq(saleOrderItems.tenantId, tenantId)));
    }

    const after = await tx
      .select({ quantity: saleOrderItems.quantity, dispatched: saleOrderItems.dispatchedQuantity })
      .from(saleOrderItems)
      .where(and(eq(saleOrderItems.saleOrderId, id), eq(saleOrderItems.tenantId, tenantId)));
    const fullyDispatched = after.every((line) => Number(line.dispatched) >= Number(line.quantity));

    const [updated] = await tx
      .update(saleOrders)
      .set({ status: fullyDispatched ? 'FULFILLED' : 'PARTIALLY_FULFILLED', updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId)))
      .returning();

    await logStatusChange(tx, tenantId, id, existing.status, updated!.status, userId);
    return { before: existing, after: updated! };
  });
}

export async function cancelSaleOrder(tenantId: string, id: string, reason: string, userId: string) {
  const existing = await getSaleOrderById(tenantId, id);
  if (existing.status === 'CANCELLED') throw new ConflictError('This sale order is already cancelled');
  if (existing.status === 'FULFILLED') throw new ConflictError('A fully fulfilled sale order cannot be cancelled');

  return db.transaction(async (tx) => {
    for (const item of existing.items) {
      const reserved = Number(item.reservedQuantity);
      if (reserved <= 0) continue;
      const warehouseId = item.warehouseId ?? existing.warehouseId;
      await releaseReservedStock(tx, { tenantId, productId: item.productId, warehouseId, quantity: reserved, referenceType: 'SALE_ORDER', referenceId: existing.id });
      await tx.update(saleOrderItems).set({ reservedQuantity: '0', updatedAt: new Date() }).where(eq(saleOrderItems.id, item.id));
    }

    const [updated] = await tx
      .update(saleOrders)
      .set({ status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason, updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId)))
      .returning();

    await logStatusChange(tx, tenantId, id, existing.status, 'CANCELLED', userId, reason);
    return { before: existing, after: updated! };
  });
}

export async function deleteSaleOrder(tenantId: string, id: string, deletedBy: string) {
  const existing = await getSaleOrderById(tenantId, id);
  if (existing.status !== 'DRAFT') throw new ConflictError('Only a draft sale order can be deleted; cancel it instead');

  await db
    .update(saleOrders)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(saleOrders.id, id), eq(saleOrders.tenantId, tenantId)));

  return existing;
}

/** Non-throwing check used by the route layer to decide whether "Export" is offered at all. */
export function canExportSaleOrders(): boolean {
  return hasPermission(PERMISSIONS.SO_EXPORT);
}

/** Guards a rate edited away from the product's standard selling price — there is no Price List module yet, so that price is the only baseline to compare against. */
async function assertLineRatesAllowed(tenantId: string, items: Array<{ productId: string; unitRate: number }>): Promise<void> {
  const productIds = [...new Set(items.map((i) => i.productId))];
  const found = await db.query.products.findMany({
    where: and(eq(products.tenantId, tenantId), inArray(products.id, productIds)),
    columns: { id: true, standardSellingPrice: true },
  });
  const priceById = new Map(found.map((p) => [p.id, Number(p.standardSellingPrice)]));

  const overridden = items.some((item) => {
    const standard = priceById.get(item.productId);
    return standard !== undefined && standard !== item.unitRate;
  });
  if (overridden && !hasPermission(PERMISSIONS.SO_OVERRIDE_RATE)) {
    throw new ForbiddenError(PERMISSIONS.SO_OVERRIDE_RATE);
  }
}
