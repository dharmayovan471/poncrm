import { and, count, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import {
  db,
  goodsReceiptNotes,
  productCategories,
  products,
  purchaseInvoices,
  purchaseOrderItems,
  purchaseOrders,
  purchaseReturns,
  suppliers,
  warehouses,
} from '../db';

export interface DashboardRange {
  dateFrom?: string;
  dateTo?: string;
  warehouseId?: string;
  supplierId?: string;
}

const num = (value: unknown): number => (value === null || value === undefined ? 0 : Number(value));

/** Orders that were actually committed to — drafts and cancellations are not spend. */
function committedPoConditions(tenantId: string, range: DashboardRange) {
  const conditions = [
    eq(purchaseOrders.tenantId, tenantId),
    isNull(purchaseOrders.deletedAt),
    sql`${purchaseOrders.status} not in ('DRAFT', 'CANCELLED')`,
  ];
  if (range.dateFrom) conditions.push(gte(purchaseOrders.poDate, range.dateFrom));
  if (range.dateTo) conditions.push(lte(purchaseOrders.poDate, range.dateTo));
  if (range.warehouseId) conditions.push(eq(purchaseOrders.warehouseId, range.warehouseId));
  if (range.supplierId) conditions.push(eq(purchaseOrders.supplierId, range.supplierId));
  return and(...conditions);
}

/**
 * Headline figures for the Purchase Dashboard (spec §2).
 *
 * "Outstanding to suppliers" is now real: it is the unpaid balance across
 * verified purchase invoices, not an approximation from purchase value.
 * Drafts and cancelled invoices are excluded — neither is money owed.
 */
export async function getPurchaseSummary(tenantId: string, range: DashboardRange) {
  const committed = committedPoConditions(tenantId, range);
  const monthStart = new Date();
  monthStart.setDate(1);
  const monthStartStr = monthStart.toISOString().slice(0, 10);

  const poStatusCount = (status: 'PENDING_APPROVAL' | 'APPROVED' | 'PARTIALLY_RECEIVED') =>
    db
      .select({ value: count() })
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.tenantId, tenantId),
          isNull(purchaseOrders.deletedAt),
          eq(purchaseOrders.status, status),
        ),
      );

  const [
    [totalRow],
    [monthRow],
    [pendingApprovalRow],
    [approvedRow],
    [awaitingReceiptRow],
    [returnRow],
    [supplierRow],
    [orderCountRow],
    [outstandingRow],
  ] = await Promise.all([
    db.select({ value: sql<string>`coalesce(sum(${purchaseOrders.grandTotal}), 0)` }).from(purchaseOrders).where(committed),
    db
      .select({ value: sql<string>`coalesce(sum(${purchaseOrders.grandTotal}), 0)` })
      .from(purchaseOrders)
      .where(and(committedPoConditions(tenantId, { ...range, dateFrom: monthStartStr }))),
    poStatusCount('PENDING_APPROVAL'),
    poStatusCount('APPROVED'),
    // Approved or partly received = goods still owed by suppliers.
    db
      .select({ value: count() })
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.tenantId, tenantId),
          isNull(purchaseOrders.deletedAt),
          sql`${purchaseOrders.status} in ('APPROVED', 'PARTIALLY_RECEIVED')`,
        ),
      ),
    db
      .select({ value: sql<string>`coalesce(sum(${purchaseReturns.totalValue}), 0)`, rows: count() })
      .from(purchaseReturns)
      .where(
        and(
          eq(purchaseReturns.tenantId, tenantId),
          isNull(purchaseReturns.deletedAt),
          eq(purchaseReturns.status, 'POSTED'),
        ),
      ),
    db
      .select({ value: count() })
      .from(suppliers)
      .where(and(eq(suppliers.tenantId, tenantId), isNull(suppliers.deletedAt), eq(suppliers.status, 'ACTIVE'))),
    db.select({ value: count() }).from(purchaseOrders).where(committed),
    // Unpaid balance across live invoices — the real accounts-payable figure.
    db
      .select({
        value: sql<string>`coalesce(sum(${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount}), 0)`,
        overdue: sql<string>`coalesce(sum(case when ${purchaseInvoices.dueDate} is not null and ${purchaseInvoices.dueDate} < current_date then ${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount} else 0 end), 0)`,
        invoices: count(),
      })
      .from(purchaseInvoices)
      .where(
        and(
          eq(purchaseInvoices.tenantId, tenantId),
          isNull(purchaseInvoices.deletedAt),
          sql`${purchaseInvoices.status} not in ('DRAFT', 'CANCELLED')`,
          sql`${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount} > 0`,
        ),
      ),
  ]);

  return {
    totalPurchase: num(totalRow?.value),
    currentMonthPurchase: num(monthRow?.value),
    pendingApprovalOrders: pendingApprovalRow?.value ?? 0,
    approvedOrders: approvedRow?.value ?? 0,
    awaitingReceiptOrders: awaitingReceiptRow?.value ?? 0,
    purchaseReturnValue: num(returnRow?.value),
    purchaseReturnCount: returnRow?.rows ?? 0,
    activeSuppliers: supplierRow?.value ?? 0,
    committedOrderCount: orderCountRow?.value ?? 0,
    supplierOutstanding: num(outstandingRow?.value),
    supplierOverdue: num(outstandingRow?.overdue),
    outstandingInvoiceCount: outstandingRow?.invoices ?? 0,
  };
}

/** Committed purchase value per calendar month. */
export async function getPurchaseTrend(tenantId: string, range: DashboardRange) {
  const rows = await db
    .select({
      month: sql<string>`to_char(${purchaseOrders.poDate}, 'YYYY-MM')`,
      value: sql<string>`coalesce(sum(${purchaseOrders.grandTotal}), 0)`,
      orders: count(),
    })
    .from(purchaseOrders)
    .where(committedPoConditions(tenantId, range))
    .groupBy(sql`to_char(${purchaseOrders.poDate}, 'YYYY-MM')`)
    .orderBy(sql`to_char(${purchaseOrders.poDate}, 'YYYY-MM')`);

  return rows.map((r) => ({ month: r.month, value: num(r.value), orders: r.orders }));
}

export async function getPurchaseBySupplier(tenantId: string, range: DashboardRange, limit = 10) {
  const rows = await db
    .select({
      supplierId: purchaseOrders.supplierId,
      supplierName: suppliers.supplierName,
      value: sql<string>`coalesce(sum(${purchaseOrders.grandTotal}), 0)`,
      orders: count(),
    })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(committedPoConditions(tenantId, range))
    .groupBy(purchaseOrders.supplierId, suppliers.supplierName)
    .orderBy(desc(sql`sum(${purchaseOrders.grandTotal})`))
    .limit(limit);

  return rows.map((r) => ({ supplierId: r.supplierId, supplierName: r.supplierName, value: num(r.value), orders: r.orders }));
}

/** Line-level spend rolled up by the product's category. */
export async function getPurchaseByCategory(tenantId: string, range: DashboardRange, limit = 10) {
  const rows = await db
    .select({
      categoryId: products.productCategoryId,
      categoryName: sql<string>`coalesce(${productCategories.name}, 'Uncategorised')`,
      value: sql<string>`coalesce(sum(${purchaseOrderItems.lineTotal}), 0)`,
    })
    .from(purchaseOrderItems)
    .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderItems.purchaseOrderId))
    .innerJoin(products, eq(products.id, purchaseOrderItems.productId))
    .leftJoin(productCategories, eq(productCategories.id, products.productCategoryId))
    .where(committedPoConditions(tenantId, range))
    .groupBy(products.productCategoryId, productCategories.name)
    .orderBy(desc(sql`sum(${purchaseOrderItems.lineTotal})`))
    .limit(limit);

  return rows.map((r) => ({ categoryId: r.categoryId, categoryName: r.categoryName, value: num(r.value) }));
}

export async function getPurchaseByProduct(tenantId: string, range: DashboardRange, limit = 10) {
  const rows = await db
    .select({
      productId: purchaseOrderItems.productId,
      productName: products.productName,
      sku: products.sku,
      quantity: sql<string>`coalesce(sum(${purchaseOrderItems.quantity}), 0)`,
      value: sql<string>`coalesce(sum(${purchaseOrderItems.lineTotal}), 0)`,
    })
    .from(purchaseOrderItems)
    .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderItems.purchaseOrderId))
    .innerJoin(products, eq(products.id, purchaseOrderItems.productId))
    .where(committedPoConditions(tenantId, range))
    .groupBy(purchaseOrderItems.productId, products.productName, products.sku)
    .orderBy(desc(sql`sum(${purchaseOrderItems.lineTotal})`))
    .limit(limit);

  return rows.map((r) => ({ productId: r.productId, productName: r.productName, sku: r.sku, quantity: num(r.quantity), value: num(r.value) }));
}

export async function getPurchaseByWarehouse(tenantId: string, range: DashboardRange) {
  const rows = await db
    .select({
      warehouseId: purchaseOrders.warehouseId,
      warehouseName: warehouses.name,
      value: sql<string>`coalesce(sum(${purchaseOrders.grandTotal}), 0)`,
      orders: count(),
    })
    .from(purchaseOrders)
    .innerJoin(warehouses, eq(warehouses.id, purchaseOrders.warehouseId))
    .where(committedPoConditions(tenantId, range))
    .groupBy(purchaseOrders.warehouseId, warehouses.name)
    .orderBy(desc(sql`sum(${purchaseOrders.grandTotal})`));

  return rows.map((r) => ({ warehouseId: r.warehouseId, warehouseName: r.warehouseName, value: num(r.value), orders: r.orders }));
}

export async function getPurchaseReturnTrend(tenantId: string, range: DashboardRange) {
  const conditions = [
    eq(purchaseReturns.tenantId, tenantId),
    isNull(purchaseReturns.deletedAt),
    eq(purchaseReturns.status, 'POSTED'),
  ];
  if (range.dateFrom) conditions.push(gte(purchaseReturns.returnDate, range.dateFrom));
  if (range.dateTo) conditions.push(lte(purchaseReturns.returnDate, range.dateTo));

  const rows = await db
    .select({
      month: sql<string>`to_char(${purchaseReturns.returnDate}, 'YYYY-MM')`,
      value: sql<string>`coalesce(sum(${purchaseReturns.totalValue}), 0)`,
      returns: count(),
    })
    .from(purchaseReturns)
    .where(and(...conditions))
    .groupBy(sql`to_char(${purchaseReturns.returnDate}, 'YYYY-MM')`)
    .orderBy(sql`to_char(${purchaseReturns.returnDate}, 'YYYY-MM')`);

  return rows.map((r) => ({ month: r.month, value: num(r.value), returns: r.returns }));
}

/** PO count by status — the pipeline view. */
export async function getPurchaseOrderStatusBreakdown(tenantId: string) {
  const rows = await db
    .select({ status: purchaseOrders.status, value: count() })
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.tenantId, tenantId), isNull(purchaseOrders.deletedAt)))
    .groupBy(purchaseOrders.status);

  return rows.map((r) => ({ status: r.status, count: r.value }));
}

/** Receipts still to be matched against their orders. */
export async function getRecentGrns(tenantId: string, limit = 5) {
  return db
    .select({
      id: goodsReceiptNotes.id,
      grnNumber: goodsReceiptNotes.grnNumber,
      grnDate: goodsReceiptNotes.grnDate,
      supplierName: suppliers.supplierName,
      totalValue: goodsReceiptNotes.totalValue,
    })
    .from(goodsReceiptNotes)
    .innerJoin(suppliers, eq(suppliers.id, goodsReceiptNotes.supplierId))
    .where(
      and(
        eq(goodsReceiptNotes.tenantId, tenantId),
        isNull(goodsReceiptNotes.deletedAt),
        eq(goodsReceiptNotes.status, 'POSTED'),
      ),
    )
    .orderBy(desc(goodsReceiptNotes.postedAt))
    .limit(limit);
}