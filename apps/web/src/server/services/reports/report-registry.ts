import { and, asc, count, desc, eq, gte, ilike, isNull, lte, sql, type SQL } from 'drizzle-orm';
import { PERMISSIONS, type PermissionCode, type ReportDefinition, type ReportQuery } from '@pon/shared';
import {
  batches,
  db,
  goodsReceiptNotes,
  grnItems,
  openingStocks,
  productCategories,
  products,
  purchaseInvoiceItems,
  purchaseInvoices,
  purchaseOrderItems,
  purchaseOrders,
  purchaseReturnItems,
  purchaseReturns,
  serialNumbers,
  stockAdjustmentItems,
  stockAdjustments,
  stockBalances,
  stockCountItems,
  stockCounts,
  stockLedger,
  stockTransferItems,
  stockTransfers,
  suppliers,
  warehouses,
} from '../../db';
import { CRM_REPORT_SPECS } from './crm-reports';
import { MARKETING_REPORT_SPECS } from './marketing-reports';
import { COMMERCIAL_REPORT_SPECS } from './commercial-reports';
import { SALES_REPORT_SPECS } from './sales-reports';
import { HR_REPORT_SPECS } from './hr-reports';

export interface ReportResult {
  rows: Record<string, unknown>[];
  /** Totals across EVERY matching row, not just the page — a page total would mislead. */
  totals: Record<string, number>;
  total: number;
}

export interface ReportSpec extends ReportDefinition {
  permission: PermissionCode;
  run(tenantId: string, query: ReportQuery): Promise<ReportResult>;
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const paged = <T>(rows: T[], query: ReportQuery) =>
  rows.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);

/** Sums the named columns across the full result set. */
function sumColumns(rows: Record<string, unknown>[], keys: string[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const key of keys) {
    totals[key] = Math.round(rows.reduce((sum, row) => sum + num(row[key]), 0) * 10000) / 10000;
  }
  return totals;
}

/* ------------------------------------------------------------------ */
/* Shared condition builders                                           */
/* ------------------------------------------------------------------ */

function poConditions(tenantId: string, q: ReportQuery): SQL[] {
  const c: SQL[] = [eq(purchaseOrders.tenantId, tenantId), isNull(purchaseOrders.deletedAt)];
  if (q.dateFrom) c.push(gte(purchaseOrders.poDate, q.dateFrom));
  if (q.dateTo) c.push(lte(purchaseOrders.poDate, q.dateTo));
  if (q.supplierId) c.push(eq(purchaseOrders.supplierId, q.supplierId));
  if (q.warehouseId) c.push(eq(purchaseOrders.warehouseId, q.warehouseId));
  if (q.search) c.push(ilike(purchaseOrders.poNumber, `%${q.search}%`));
  return c;
}

/* ------------------------------------------------------------------ */
/* PURCHASE REPORTS                                                    */
/* ------------------------------------------------------------------ */

const purchaseRegister: ReportSpec = {
  id: 'purchase-register',
  name: 'Purchase Register',
  group: 'PURCHASE',
  description: 'Every purchase invoice line with its tax breakdown.',
  permission: PERMISSIONS.INVOICE_VIEW,
  filters: ['dateFrom', 'dateTo', 'supplierId', 'warehouseId', 'search'],
  columns: [
    { key: 'invoiceNumber', label: 'Invoice No' },
    { key: 'invoiceDate', label: 'Invoice Date', type: 'date' },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'poNumber', label: 'PO Number' },
    { key: 'grnNumber', label: 'GRN Number' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'quantity', label: 'Qty', type: 'number', total: true },
    { key: 'unitRate', label: 'Rate', type: 'money' },
    { key: 'grossAmount', label: 'Gross', type: 'money', total: true },
    { key: 'discountAmount', label: 'Discount', type: 'money', total: true },
    { key: 'taxableAmount', label: 'Taxable', type: 'money', total: true },
    { key: 'cgstAmount', label: 'CGST', type: 'money', total: true },
    { key: 'sgstAmount', label: 'SGST', type: 'money', total: true },
    { key: 'igstAmount', label: 'IGST', type: 'money', total: true },
    { key: 'lineTotal', label: 'Net Amount', type: 'money', total: true },
    { key: 'status', label: 'Payment Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(purchaseInvoices.tenantId, tenantId), isNull(purchaseInvoices.deletedAt)];
    if (q.dateFrom) c.push(gte(purchaseInvoices.invoiceDate, q.dateFrom));
    if (q.dateTo) c.push(lte(purchaseInvoices.invoiceDate, q.dateTo));
    if (q.supplierId) c.push(eq(purchaseInvoices.supplierId, q.supplierId));
    if (q.warehouseId) c.push(eq(purchaseInvoices.warehouseId, q.warehouseId));
    if (q.search) c.push(ilike(purchaseInvoices.invoiceNumber, `%${q.search}%`));

    const rows = await db
      .select({
        invoiceNumber: purchaseInvoices.invoiceNumber,
        invoiceDate: purchaseInvoices.invoiceDate,
        supplierName: suppliers.supplierName,
        poNumber: purchaseOrders.poNumber,
        grnNumber: goodsReceiptNotes.grnNumber,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = coalesce(${products.purchaseUomId}, ${products.uomId}))`,
        quantity: purchaseInvoiceItems.quantity,
        unitRate: purchaseInvoiceItems.unitRate,
        // Rounded here: numeric * numeric keeps both scales, so an unrounded
        // product renders as 10000.000000 rather than a money figure.
        grossAmount: sql<string>`round(${purchaseInvoiceItems.quantity} * ${purchaseInvoiceItems.unitRate}, 2)`,
        discountAmount: purchaseInvoiceItems.discountAmount,
        taxableAmount: purchaseInvoiceItems.taxableAmount,
        cgstAmount: purchaseInvoiceItems.cgstAmount,
        sgstAmount: purchaseInvoiceItems.sgstAmount,
        igstAmount: purchaseInvoiceItems.igstAmount,
        lineTotal: purchaseInvoiceItems.lineTotal,
        status: purchaseInvoices.status,
      })
      .from(purchaseInvoiceItems)
      .innerJoin(purchaseInvoices, eq(purchaseInvoices.id, purchaseInvoiceItems.purchaseInvoiceId))
      .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
      .innerJoin(products, eq(products.id, purchaseInvoiceItems.productId))
      .leftJoin(purchaseOrders, eq(purchaseOrders.id, purchaseInvoices.purchaseOrderId))
      .leftJoin(goodsReceiptNotes, eq(goodsReceiptNotes.id, purchaseInvoices.grnId))
      .where(and(...c))
      .orderBy(desc(purchaseInvoices.invoiceDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['quantity', 'grossAmount', 'discountAmount', 'taxableAmount', 'cgstAmount', 'sgstAmount', 'igstAmount', 'lineTotal']),
      total: rows.length,
    };
  },
};

const invoiceRegister: ReportSpec = {
  id: 'purchase-invoice-register',
  name: 'Purchase Invoice Register',
  group: 'PURCHASE',
  description: 'Invoice-level view with paid and outstanding balances.',
  permission: PERMISSIONS.INVOICE_VIEW,
  filters: ['dateFrom', 'dateTo', 'supplierId', 'status', 'search'],
  columns: [
    { key: 'invoiceNumber', label: 'Invoice No' },
    { key: 'invoiceDate', label: 'Date', type: 'date' },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'poNumber', label: 'PO Number' },
    { key: 'grnNumber', label: 'GRN Number' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'taxableAmount', label: 'Taxable Value', type: 'money', total: true },
    { key: 'totalTaxAmount', label: 'Tax', type: 'money', total: true },
    { key: 'invoiceTotal', label: 'Invoice Total', type: 'money', total: true },
    { key: 'paidAmount', label: 'Paid', type: 'money', total: true },
    { key: 'outstandingAmount', label: 'Outstanding', type: 'money', total: true },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(purchaseInvoices.tenantId, tenantId), isNull(purchaseInvoices.deletedAt)];
    if (q.dateFrom) c.push(gte(purchaseInvoices.invoiceDate, q.dateFrom));
    if (q.dateTo) c.push(lte(purchaseInvoices.invoiceDate, q.dateTo));
    if (q.supplierId) c.push(eq(purchaseInvoices.supplierId, q.supplierId));
    if (q.status) c.push(sql`${purchaseInvoices.status}::text = ${q.status}`);
    if (q.search) c.push(ilike(purchaseInvoices.invoiceNumber, `%${q.search}%`));

    const rows = await db
      .select({
        invoiceNumber: purchaseInvoices.invoiceNumber,
        invoiceDate: purchaseInvoices.invoiceDate,
        supplierName: suppliers.supplierName,
        poNumber: purchaseOrders.poNumber,
        grnNumber: goodsReceiptNotes.grnNumber,
        warehouseName: warehouses.name,
        taxableAmount: purchaseInvoices.taxableAmount,
        totalTaxAmount: purchaseInvoices.totalTaxAmount,
        invoiceTotal: purchaseInvoices.invoiceTotal,
        paidAmount: purchaseInvoices.paidAmount,
        outstandingAmount: sql<string>`${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount}`,
        status: purchaseInvoices.status,
      })
      .from(purchaseInvoices)
      .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
      .leftJoin(purchaseOrders, eq(purchaseOrders.id, purchaseInvoices.purchaseOrderId))
      .leftJoin(goodsReceiptNotes, eq(goodsReceiptNotes.id, purchaseInvoices.grnId))
      .leftJoin(warehouses, eq(warehouses.id, purchaseInvoices.warehouseId))
      .where(and(...c))
      .orderBy(desc(purchaseInvoices.invoiceDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['taxableAmount', 'totalTaxAmount', 'invoiceTotal', 'paidAmount', 'outstandingAmount']),
      total: rows.length,
    };
  },
};

const purchaseOrderReport: ReportSpec = {
  id: 'purchase-order-report',
  name: 'Purchase Order Report',
  group: 'PURCHASE',
  description: 'Orders with ordered, received and pending quantities.',
  permission: PERMISSIONS.PO_VIEW,
  filters: ['dateFrom', 'dateTo', 'supplierId', 'warehouseId', 'status', 'search'],
  columns: [
    { key: 'poNumber', label: 'PO Number' },
    { key: 'poDate', label: 'PO Date', type: 'date' },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'grandTotal', label: 'PO Amount', type: 'money', total: true },
    { key: 'orderedQuantity', label: 'Ordered', type: 'number', total: true },
    { key: 'receivedQuantity', label: 'Received', type: 'number', total: true },
    { key: 'pendingQuantity', label: 'Pending', type: 'number', total: true },
    { key: 'expectedDeliveryDate', label: 'Expected', type: 'date' },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c = poConditions(tenantId, q);
    if (q.status) c.push(sql`${purchaseOrders.status}::text = ${q.status}`);

    const rows = await db
      .select({
        poNumber: purchaseOrders.poNumber,
        poDate: purchaseOrders.poDate,
        supplierName: suppliers.supplierName,
        warehouseName: warehouses.name,
        grandTotal: purchaseOrders.grandTotal,
        orderedQuantity: sql<string>`coalesce(sum(${purchaseOrderItems.quantity}), 0)`,
        receivedQuantity: sql<string>`coalesce(sum(${purchaseOrderItems.receivedQuantity}), 0)`,
        pendingQuantity: sql<string>`coalesce(sum(${purchaseOrderItems.quantity} - ${purchaseOrderItems.receivedQuantity}), 0)`,
        expectedDeliveryDate: purchaseOrders.expectedDeliveryDate,
        status: purchaseOrders.status,
      })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .innerJoin(warehouses, eq(warehouses.id, purchaseOrders.warehouseId))
      .leftJoin(purchaseOrderItems, eq(purchaseOrderItems.purchaseOrderId, purchaseOrders.id))
      .where(and(...c))
      .groupBy(purchaseOrders.id, suppliers.supplierName, warehouses.name)
      .orderBy(desc(purchaseOrders.poDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['grandTotal', 'orderedQuantity', 'receivedQuantity', 'pendingQuantity']),
      total: rows.length,
    };
  },
};

const pendingPurchaseOrders: ReportSpec = {
  id: 'pending-purchase-orders',
  name: 'Pending Purchase Orders',
  group: 'PURCHASE',
  description: 'Approved order lines with quantity still owed by the supplier.',
  note: 'Only lines where ordered exceeds received. Days pending counts from the expected delivery date; negative means not yet due.',
  permission: PERMISSIONS.PO_VIEW,
  filters: ['supplierId', 'warehouseId', 'search'],
  columns: [
    { key: 'poNumber', label: 'PO Number' },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'orderedQuantity', label: 'Ordered', type: 'number', total: true },
    { key: 'receivedQuantity', label: 'Received', type: 'number', total: true },
    { key: 'pendingQuantity', label: 'Pending', type: 'number', total: true },
    { key: 'expectedDeliveryDate', label: 'Expected', type: 'date' },
    { key: 'daysPending', label: 'Days Overdue', type: 'number' },
    { key: 'pendingValue', label: 'Pending Value', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [
      eq(purchaseOrders.tenantId, tenantId),
      isNull(purchaseOrders.deletedAt),
      sql`${purchaseOrders.status} in ('APPROVED', 'PARTIALLY_RECEIVED')`,
      sql`${purchaseOrderItems.quantity} > ${purchaseOrderItems.receivedQuantity}`,
    ];
    if (q.supplierId) c.push(eq(purchaseOrders.supplierId, q.supplierId));
    if (q.warehouseId) c.push(eq(purchaseOrders.warehouseId, q.warehouseId));
    if (q.search) c.push(ilike(purchaseOrders.poNumber, `%${q.search}%`));

    const rows = await db
      .select({
        poNumber: purchaseOrders.poNumber,
        supplierName: suppliers.supplierName,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = coalesce(${products.purchaseUomId}, ${products.uomId}))`,
        orderedQuantity: purchaseOrderItems.quantity,
        receivedQuantity: purchaseOrderItems.receivedQuantity,
        pendingQuantity: sql<string>`${purchaseOrderItems.quantity} - ${purchaseOrderItems.receivedQuantity}`,
        expectedDeliveryDate: purchaseOrders.expectedDeliveryDate,
        daysPending: sql<string>`coalesce(current_date - ${purchaseOrders.expectedDeliveryDate}, 0)`,
        pendingValue: sql<string>`round((${purchaseOrderItems.quantity} - ${purchaseOrderItems.receivedQuantity}) * ${purchaseOrderItems.unitRate}, 2)`,
      })
      .from(purchaseOrderItems)
      .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderItems.purchaseOrderId))
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .innerJoin(products, eq(products.id, purchaseOrderItems.productId))
      .where(and(...c))
      .orderBy(desc(sql`coalesce(current_date - ${purchaseOrders.expectedDeliveryDate}, 0)`));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['orderedQuantity', 'receivedQuantity', 'pendingQuantity', 'pendingValue']),
      total: rows.length,
    };
  },
};

const supplierPurchase: ReportSpec = {
  id: 'supplier-wise-purchase',
  name: 'Supplier-wise Purchase',
  group: 'PURCHASE',
  description: 'Purchase, returns and net purchase per supplier.',
  permission: PERMISSIONS.PO_VIEW,
  filters: ['dateFrom', 'dateTo', 'supplierId'],
  columns: [
    { key: 'supplierName', label: 'Supplier' },
    { key: 'supplierCode', label: 'Code' },
    { key: 'totalOrders', label: 'Total PO', type: 'number', total: true },
    { key: 'totalPurchase', label: 'Total Purchase', type: 'money', total: true },
    { key: 'purchaseReturn', label: 'Return', type: 'money', total: true },
    { key: 'netPurchase', label: 'Net Purchase', type: 'money', total: true },
    { key: 'outstanding', label: 'Outstanding', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c = poConditions(tenantId, q);
    c.push(sql`${purchaseOrders.status} not in ('DRAFT', 'CANCELLED')`);

    const orders = await db
      .select({
        supplierId: purchaseOrders.supplierId,
        supplierName: suppliers.supplierName,
        supplierCode: suppliers.supplierCode,
        totalOrders: count(),
        totalPurchase: sql<string>`coalesce(sum(${purchaseOrders.grandTotal}), 0)`,
      })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .where(and(...c))
      .groupBy(purchaseOrders.supplierId, suppliers.supplierName, suppliers.supplierCode);

    // Returns and outstanding are separate aggregates keyed by supplier.
    const [returns, outstanding] = await Promise.all([
      db
        .select({ supplierId: purchaseReturns.supplierId, value: sql<string>`coalesce(sum(${purchaseReturns.totalValue}), 0)` })
        .from(purchaseReturns)
        .where(and(eq(purchaseReturns.tenantId, tenantId), isNull(purchaseReturns.deletedAt), eq(purchaseReturns.status, 'POSTED')))
        .groupBy(purchaseReturns.supplierId),
      db
        .select({
          supplierId: purchaseInvoices.supplierId,
          value: sql<string>`coalesce(sum(${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount}), 0)`,
        })
        .from(purchaseInvoices)
        .where(
          and(
            eq(purchaseInvoices.tenantId, tenantId),
            isNull(purchaseInvoices.deletedAt),
            sql`${purchaseInvoices.status} not in ('DRAFT', 'CANCELLED')`,
          ),
        )
        .groupBy(purchaseInvoices.supplierId),
    ]);

    const returnBySupplier = new Map(returns.map((r) => [r.supplierId, num(r.value)]));
    const outstandingBySupplier = new Map(outstanding.map((r) => [r.supplierId, num(r.value)]));

    const rows = orders
      .map((o) => {
        const ret = returnBySupplier.get(o.supplierId) ?? 0;
        return {
          supplierName: o.supplierName,
          supplierCode: o.supplierCode,
          totalOrders: o.totalOrders,
          totalPurchase: num(o.totalPurchase),
          purchaseReturn: ret,
          netPurchase: Math.round((num(o.totalPurchase) - ret) * 100) / 100,
          outstanding: outstandingBySupplier.get(o.supplierId) ?? 0,
        };
      })
      .sort((a, b) => b.totalPurchase - a.totalPurchase);

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['totalOrders', 'totalPurchase', 'purchaseReturn', 'netPurchase', 'outstanding']),
      total: rows.length,
    };
  },
};

const productPurchase: ReportSpec = {
  id: 'product-wise-purchase',
  name: 'Product-wise Purchase',
  group: 'PURCHASE',
  description: 'Quantity bought per product with average, lowest and highest rate paid.',
  permission: PERMISSIONS.PO_VIEW,
  filters: ['dateFrom', 'dateTo', 'productId', 'productCategoryId', 'supplierId'],
  columns: [
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'sku', label: 'SKU' },
    { key: 'categoryName', label: 'Category' },
    { key: 'quantity', label: 'Quantity', type: 'number', total: true },
    { key: 'avgRate', label: 'Avg Rate', type: 'money' },
    { key: 'minRate', label: 'Lowest Rate', type: 'money' },
    { key: 'maxRate', label: 'Highest Rate', type: 'money' },
    { key: 'totalValue', label: 'Total Value', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c = poConditions(tenantId, q);
    c.push(sql`${purchaseOrders.status} not in ('DRAFT', 'CANCELLED')`);
    if (q.productId) c.push(eq(purchaseOrderItems.productId, q.productId));
    if (q.productCategoryId) c.push(eq(products.productCategoryId, q.productCategoryId));

    const rows = await db
      .select({
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = coalesce(${products.purchaseUomId}, ${products.uomId}))`,
        sku: products.sku,
        categoryName: sql<string>`coalesce(${productCategories.name}, 'Uncategorised')`,
        quantity: sql<string>`coalesce(sum(${purchaseOrderItems.quantity}), 0)`,
        // Weighted by quantity, not a mean of rates — otherwise one tiny order skews it.
        avgRate: sql<string>`round(coalesce(sum(${purchaseOrderItems.quantity} * ${purchaseOrderItems.unitRate}) / nullif(sum(${purchaseOrderItems.quantity}), 0), 0), 2)`,
        minRate: sql<string>`coalesce(min(${purchaseOrderItems.unitRate}), 0)`,
        maxRate: sql<string>`coalesce(max(${purchaseOrderItems.unitRate}), 0)`,
        totalValue: sql<string>`coalesce(sum(${purchaseOrderItems.lineTotal}), 0)`,
      })
      .from(purchaseOrderItems)
      .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderItems.purchaseOrderId))
      .innerJoin(products, eq(products.id, purchaseOrderItems.productId))
      .leftJoin(productCategories, eq(productCategories.id, products.productCategoryId))
      .where(and(...c))
      .groupBy(purchaseOrderItems.productId, products.productName, products.sku, productCategories.name, products.uomId, products.purchaseUomId)
      .orderBy(desc(sql`sum(${purchaseOrderItems.lineTotal})`));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['quantity', 'totalValue']), total: rows.length };
  },
};

const purchaseTax: ReportSpec = {
  id: 'purchase-tax-report',
  name: 'Purchase Tax Report',
  group: 'PURCHASE',
  description: 'Tax charged per invoice, split by head for GST filing.',
  permission: PERMISSIONS.INVOICE_VIEW,
  filters: ['dateFrom', 'dateTo', 'supplierId'],
  columns: [
    { key: 'invoiceNumber', label: 'Invoice No' },
    { key: 'invoiceDate', label: 'Date', type: 'date' },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'gstNumber', label: 'Supplier GSTIN' },
    { key: 'taxableAmount', label: 'Taxable', type: 'money', total: true },
    { key: 'cgstAmount', label: 'CGST', type: 'money', total: true },
    { key: 'sgstAmount', label: 'SGST', type: 'money', total: true },
    { key: 'igstAmount', label: 'IGST', type: 'money', total: true },
    { key: 'cessAmount', label: 'Cess', type: 'money', total: true },
    { key: 'totalTaxAmount', label: 'Total Tax', type: 'money', total: true },
    { key: 'invoiceTotal', label: 'Invoice Total', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [
      eq(purchaseInvoices.tenantId, tenantId),
      isNull(purchaseInvoices.deletedAt),
      // A cancelled bill carries no input tax credit.
      sql`${purchaseInvoices.status} <> 'CANCELLED'`,
    ];
    if (q.dateFrom) c.push(gte(purchaseInvoices.invoiceDate, q.dateFrom));
    if (q.dateTo) c.push(lte(purchaseInvoices.invoiceDate, q.dateTo));
    if (q.supplierId) c.push(eq(purchaseInvoices.supplierId, q.supplierId));

    const rows = await db
      .select({
        invoiceNumber: purchaseInvoices.invoiceNumber,
        invoiceDate: purchaseInvoices.invoiceDate,
        supplierName: suppliers.supplierName,
        gstNumber: suppliers.gstNumber,
        taxableAmount: purchaseInvoices.taxableAmount,
        cgstAmount: purchaseInvoices.cgstAmount,
        sgstAmount: purchaseInvoices.sgstAmount,
        igstAmount: purchaseInvoices.igstAmount,
        cessAmount: purchaseInvoices.cessAmount,
        totalTaxAmount: purchaseInvoices.totalTaxAmount,
        invoiceTotal: purchaseInvoices.invoiceTotal,
      })
      .from(purchaseInvoices)
      .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
      .where(and(...c))
      .orderBy(desc(purchaseInvoices.invoiceDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['taxableAmount', 'cgstAmount', 'sgstAmount', 'igstAmount', 'cessAmount', 'totalTaxAmount', 'invoiceTotal']),
      total: rows.length,
    };
  },
};

const grnReport: ReportSpec = {
  id: 'grn-report',
  name: 'GRN Report',
  group: 'PURCHASE',
  description: 'Goods receipts with accepted, rejected and damaged quantities.',
  permission: PERMISSIONS.GRN_VIEW,
  filters: ['dateFrom', 'dateTo', 'supplierId', 'warehouseId', 'search'],
  columns: [
    { key: 'grnNumber', label: 'GRN Number' },
    { key: 'grnDate', label: 'GRN Date', type: 'date' },
    { key: 'poNumber', label: 'PO Number' },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'receivedQuantity', label: 'Received', type: 'number', total: true },
    { key: 'acceptedQuantity', label: 'Accepted', type: 'number', total: true },
    { key: 'rejectedQuantity', label: 'Rejected', type: 'number', total: true },
    { key: 'damagedQuantity', label: 'Damaged', type: 'number', total: true },
    { key: 'batchNumber', label: 'Batch' },
    { key: 'expiryDate', label: 'Expiry', type: 'date' },
    { key: 'lineValue', label: 'Value', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(goodsReceiptNotes.tenantId, tenantId), isNull(goodsReceiptNotes.deletedAt)];
    if (q.dateFrom) c.push(gte(goodsReceiptNotes.grnDate, q.dateFrom));
    if (q.dateTo) c.push(lte(goodsReceiptNotes.grnDate, q.dateTo));
    if (q.supplierId) c.push(eq(goodsReceiptNotes.supplierId, q.supplierId));
    if (q.warehouseId) c.push(eq(goodsReceiptNotes.warehouseId, q.warehouseId));
    if (q.search) c.push(ilike(goodsReceiptNotes.grnNumber, `%${q.search}%`));

    const rows = await db
      .select({
        grnNumber: goodsReceiptNotes.grnNumber,
        grnDate: goodsReceiptNotes.grnDate,
        poNumber: purchaseOrders.poNumber,
        supplierName: suppliers.supplierName,
        warehouseName: warehouses.name,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = coalesce(${products.purchaseUomId}, ${products.uomId}))`,
        receivedQuantity: grnItems.receivedQuantity,
        acceptedQuantity: grnItems.acceptedQuantity,
        rejectedQuantity: grnItems.rejectedQuantity,
        damagedQuantity: grnItems.damagedQuantity,
        batchNumber: grnItems.batchNumber,
        expiryDate: grnItems.expiryDate,
        lineValue: grnItems.lineValue,
      })
      .from(grnItems)
      .innerJoin(goodsReceiptNotes, eq(goodsReceiptNotes.id, grnItems.grnId))
      .innerJoin(purchaseOrders, eq(purchaseOrders.id, goodsReceiptNotes.purchaseOrderId))
      .innerJoin(suppliers, eq(suppliers.id, goodsReceiptNotes.supplierId))
      .innerJoin(warehouses, eq(warehouses.id, goodsReceiptNotes.warehouseId))
      .innerJoin(products, eq(products.id, grnItems.productId))
      .where(and(...c))
      .orderBy(desc(goodsReceiptNotes.grnDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['receivedQuantity', 'acceptedQuantity', 'rejectedQuantity', 'damagedQuantity', 'lineValue']),
      total: rows.length,
    };
  },
};

const purchaseReturnReport: ReportSpec = {
  id: 'purchase-return-report',
  name: 'Purchase Return Report',
  group: 'PURCHASE',
  description: 'Goods sent back to suppliers, with reasons.',
  permission: PERMISSIONS.PURCHASE_RETURN_VIEW,
  filters: ['dateFrom', 'dateTo', 'supplierId', 'warehouseId'],
  columns: [
    { key: 'returnNumber', label: 'Return Number' },
    { key: 'returnDate', label: 'Date', type: 'date' },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'grnNumber', label: 'Against GRN' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'quantity', label: 'Quantity', type: 'number', total: true },
    { key: 'unitRate', label: 'Rate', type: 'money' },
    { key: 'lineValue', label: 'Amount', type: 'money', total: true },
    { key: 'reason', label: 'Reason', type: 'badge' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(purchaseReturns.tenantId, tenantId), isNull(purchaseReturns.deletedAt)];
    if (q.dateFrom) c.push(gte(purchaseReturns.returnDate, q.dateFrom));
    if (q.dateTo) c.push(lte(purchaseReturns.returnDate, q.dateTo));
    if (q.supplierId) c.push(eq(purchaseReturns.supplierId, q.supplierId));
    if (q.warehouseId) c.push(eq(purchaseReturns.warehouseId, q.warehouseId));

    const rows = await db
      .select({
        returnNumber: purchaseReturns.returnNumber,
        returnDate: purchaseReturns.returnDate,
        supplierName: suppliers.supplierName,
        grnNumber: goodsReceiptNotes.grnNumber,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = coalesce(${products.purchaseUomId}, ${products.uomId}))`,
        quantity: purchaseReturnItems.quantity,
        unitRate: purchaseReturnItems.unitRate,
        lineValue: purchaseReturnItems.lineValue,
        reason: purchaseReturns.reason,
      })
      .from(purchaseReturnItems)
      .innerJoin(purchaseReturns, eq(purchaseReturns.id, purchaseReturnItems.purchaseReturnId))
      .innerJoin(suppliers, eq(suppliers.id, purchaseReturns.supplierId))
      .innerJoin(goodsReceiptNotes, eq(goodsReceiptNotes.id, purchaseReturns.grnId))
      .innerJoin(products, eq(products.id, purchaseReturnItems.productId))
      .where(and(...c))
      .orderBy(desc(purchaseReturns.returnDate));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['quantity', 'lineValue']), total: rows.length };
  },
};

const supplierOutstanding: ReportSpec = {
  id: 'supplier-outstanding',
  name: 'Supplier Outstanding',
  group: 'PURCHASE',
  description: 'Unpaid invoice balances by supplier, with ageing.',
  note: 'Excludes draft and cancelled invoices — neither is money owed.',
  permission: PERMISSIONS.INVOICE_VIEW,
  filters: ['supplierId', 'search'],
  columns: [
    { key: 'invoiceNumber', label: 'Invoice No' },
    { key: 'invoiceDate', label: 'Invoice Date', type: 'date' },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'dueDate', label: 'Due Date', type: 'date' },
    { key: 'daysOverdue', label: 'Days Overdue', type: 'number' },
    { key: 'invoiceTotal', label: 'Invoice Total', type: 'money', total: true },
    { key: 'paidAmount', label: 'Paid', type: 'money', total: true },
    { key: 'outstandingAmount', label: 'Outstanding', type: 'money', total: true },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [
      eq(purchaseInvoices.tenantId, tenantId),
      isNull(purchaseInvoices.deletedAt),
      sql`${purchaseInvoices.status} not in ('DRAFT', 'CANCELLED')`,
      sql`${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount} > 0`,
    ];
    if (q.supplierId) c.push(eq(purchaseInvoices.supplierId, q.supplierId));
    if (q.search) c.push(ilike(purchaseInvoices.invoiceNumber, `%${q.search}%`));

    const rows = await db
      .select({
        invoiceNumber: purchaseInvoices.invoiceNumber,
        invoiceDate: purchaseInvoices.invoiceDate,
        supplierName: suppliers.supplierName,
        dueDate: purchaseInvoices.dueDate,
        daysOverdue: sql<string>`greatest(coalesce(current_date - ${purchaseInvoices.dueDate}, 0), 0)`,
        invoiceTotal: purchaseInvoices.invoiceTotal,
        paidAmount: purchaseInvoices.paidAmount,
        outstandingAmount: sql<string>`${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount}`,
        status: purchaseInvoices.status,
      })
      .from(purchaseInvoices)
      .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
      .where(and(...c))
      .orderBy(desc(sql`greatest(coalesce(current_date - ${purchaseInvoices.dueDate}, 0), 0)`));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['invoiceTotal', 'paidAmount', 'outstandingAmount']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* INVENTORY REPORTS                                                   */
/* ------------------------------------------------------------------ */

const stockSummary: ReportSpec = {
  id: 'stock-summary',
  name: 'Stock Summary',
  group: 'INVENTORY',
  description: 'On-hand quantity and value per product and warehouse.',
  permission: PERMISSIONS.STOCK_VIEW,
  filters: ['warehouseId', 'productCategoryId', 'search'],
  columns: [
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'sku', label: 'SKU' },
    { key: 'categoryName', label: 'Category' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'quantity', label: 'On Hand', type: 'number', total: true },
    { key: 'inTransitQuantity', label: 'In Transit', type: 'number', total: true },
    { key: 'reservedQuantity', label: 'Reserved', type: 'number', total: true },
    { key: 'avgUnitCost', label: 'Unit Cost', type: 'money' },
    { key: 'stockValue', label: 'Stock Value', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(stockBalances.tenantId, tenantId)];
    if (q.warehouseId) c.push(eq(stockBalances.warehouseId, q.warehouseId));
    if (q.productCategoryId) c.push(eq(products.productCategoryId, q.productCategoryId));
    if (q.search) c.push(sql`(${products.productName} ilike ${'%' + q.search + '%'} or ${products.sku} ilike ${'%' + q.search + '%'})`);

    const rows = await db
      .select({
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = ${products.uomId})`,
        sku: products.sku,
        categoryName: sql<string>`coalesce(${productCategories.name}, 'Uncategorised')`,
        warehouseName: warehouses.name,
        quantity: stockBalances.quantity,
        inTransitQuantity: stockBalances.inTransitQuantity,
        reservedQuantity: stockBalances.reservedQuantity,
        avgUnitCost: stockBalances.avgUnitCost,
        stockValue: stockBalances.stockValue,
      })
      .from(stockBalances)
      .innerJoin(products, eq(products.id, stockBalances.productId))
      .innerJoin(warehouses, eq(warehouses.id, stockBalances.warehouseId))
      .leftJoin(productCategories, eq(productCategories.id, products.productCategoryId))
      .where(and(...c))
      .orderBy(products.productName);

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['quantity', 'inTransitQuantity', 'reservedQuantity', 'stockValue']),
      total: rows.length,
    };
  },
};

const stockLedgerReport: ReportSpec = {
  id: 'stock-ledger',
  name: 'Stock Ledger',
  group: 'INVENTORY',
  description: 'Every stock movement with running balance.',
  note: 'Append-only. Entries are never edited or deleted; corrections appear as later reversing rows.',
  permission: PERMISSIONS.STOCK_VIEW,
  filters: ['dateFrom', 'dateTo', 'productId', 'warehouseId'],
  columns: [
    { key: 'txnDate', label: 'Date', type: 'date' },
    { key: 'referenceNumber', label: 'Transaction No' },
    { key: 'txnType', label: 'Type', type: 'badge' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'sku', label: 'SKU' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'batchNumber', label: 'Batch' },
    { key: 'openingQuantity', label: 'Opening', type: 'number' },
    { key: 'inQuantity', label: 'In', type: 'number', total: true },
    { key: 'outQuantity', label: 'Out', type: 'number', total: true },
    { key: 'balanceQuantity', label: 'Balance', type: 'number' },
    { key: 'unitCost', label: 'Unit Cost', type: 'money' },
    { key: 'stockValue', label: 'Stock Value', type: 'money' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(stockLedger.tenantId, tenantId)];
    if (q.dateFrom) c.push(gte(stockLedger.txnDate, q.dateFrom));
    if (q.dateTo) c.push(lte(stockLedger.txnDate, q.dateTo));
    if (q.productId) c.push(eq(stockLedger.productId, q.productId));
    if (q.warehouseId) c.push(eq(stockLedger.warehouseId, q.warehouseId));

    const rows = await db
      .select({
        txnDate: stockLedger.txnDate,
        referenceNumber: stockLedger.referenceNumber,
        txnType: stockLedger.txnType,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = ${products.uomId})`,
        sku: products.sku,
        warehouseName: warehouses.name,
        batchNumber: stockLedger.batchNumber,
        openingQuantity: stockLedger.openingQuantity,
        inQuantity: stockLedger.inQuantity,
        outQuantity: stockLedger.outQuantity,
        balanceQuantity: stockLedger.balanceQuantity,
        unitCost: stockLedger.unitCost,
        stockValue: stockLedger.stockValue,
      })
      .from(stockLedger)
      .innerJoin(products, eq(products.id, stockLedger.productId))
      .innerJoin(warehouses, eq(warehouses.id, stockLedger.warehouseId))
      .where(and(...c))
      .orderBy(desc(stockLedger.createdAt));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['inQuantity', 'outQuantity']), total: rows.length };
  },
};

/** Low stock, out of stock and overstock differ only by their predicate. */
function stockLevelReport(
  id: string,
  name: string,
  description: string,
  predicate: SQL,
  note?: string,
): ReportSpec {
  return {
    id,
    name,
    group: 'INVENTORY',
    description,
    note,
    permission: PERMISSIONS.STOCK_VIEW,
    filters: ['warehouseId', 'productCategoryId', 'search'],
    columns: [
      { key: 'productName', label: 'Product' },
      { key: 'uom', label: 'Unit' },
      { key: 'sku', label: 'SKU' },
      { key: 'warehouseName', label: 'Warehouse' },
      { key: 'quantity', label: 'Current Stock', type: 'number', total: true },
      { key: 'reorderLevel', label: 'Reorder Level', type: 'number' },
      { key: 'maximumStock', label: 'Maximum', type: 'number' },
      { key: 'reorderQuantity', label: 'Reorder Qty', type: 'number' },
      { key: 'stockValue', label: 'Stock Value', type: 'money', total: true },
    ],
    async run(tenantId, q) {
      const c: SQL[] = [eq(stockBalances.tenantId, tenantId), predicate];
      if (q.warehouseId) c.push(eq(stockBalances.warehouseId, q.warehouseId));
      if (q.productCategoryId) c.push(eq(products.productCategoryId, q.productCategoryId));
      if (q.search) c.push(sql`(${products.productName} ilike ${'%' + q.search + '%'} or ${products.sku} ilike ${'%' + q.search + '%'})`);

      const rows = await db
        .select({
          productName: products.productName,
          uom: sql<string>`(select u.code from uoms u where u.id = ${products.uomId})`,
          sku: products.sku,
          warehouseName: warehouses.name,
          quantity: stockBalances.quantity,
          reorderLevel: products.reorderLevel,
          maximumStock: products.maximumStock,
          reorderQuantity: products.reorderQuantity,
          stockValue: stockBalances.stockValue,
        })
        .from(stockBalances)
        .innerJoin(products, eq(products.id, stockBalances.productId))
        .innerJoin(warehouses, eq(warehouses.id, stockBalances.warehouseId))
        .where(and(...c))
        .orderBy(stockBalances.quantity);

      return { rows: paged(rows, q), totals: sumColumns(rows, ['quantity', 'stockValue']), total: rows.length };
    },
  };
}

const lowStock = stockLevelReport(
  'low-stock',
  'Low Stock',
  'Products at or below their reorder level.',
  sql`${stockBalances.quantity} > 0 and ${stockBalances.quantity} <= ${products.reorderLevel}`,
  'Excludes products already at zero — those appear in Out of Stock.',
);

const outOfStock = stockLevelReport(
  'out-of-stock',
  'Out of Stock',
  'Products with no stock on hand.',
  sql`${stockBalances.quantity} = 0`,
);

const overstock = stockLevelReport(
  'overstock',
  'Overstock',
  'Products holding more than their maximum stock level.',
  sql`${products.maximumStock} is not null and ${stockBalances.quantity} > ${products.maximumStock}`,
  'Only products with a maximum stock level configured can appear here.',
);

/** Slow-moving and dead stock differ only in the movement window. */
function movementAgeReport(id: string, name: string, description: string, defaultDays: number, note: string): ReportSpec {
  return {
    id,
    name,
    group: 'INVENTORY',
    description,
    note,
    permission: PERMISSIONS.STOCK_VIEW,
    filters: ['warehouseId', 'productCategoryId'],
    columns: [
      { key: 'productName', label: 'Product' },
      { key: 'uom', label: 'Unit' },
      { key: 'sku', label: 'SKU' },
      { key: 'warehouseName', label: 'Warehouse' },
      { key: 'quantity', label: 'Quantity', type: 'number', total: true },
      { key: 'stockValue', label: 'Stock Value', type: 'money', total: true },
      { key: 'lastMovementAt', label: 'Last Movement', type: 'date' },
      { key: 'daysSinceMovement', label: 'Days Inactive', type: 'number' },
    ],
    async run(tenantId, q) {
      const days = q.days ?? defaultDays;
      const c: SQL[] = [
        eq(stockBalances.tenantId, tenantId),
        sql`${stockBalances.quantity} > 0`,
        // Never moved counts as inactive too, which is exactly what dead stock means.
        sql`(${stockBalances.lastMovementAt} is null or ${stockBalances.lastMovementAt} < now() - (${days} || ' days')::interval)`,
      ];
      if (q.warehouseId) c.push(eq(stockBalances.warehouseId, q.warehouseId));
      if (q.productCategoryId) c.push(eq(products.productCategoryId, q.productCategoryId));

      const rows = await db
        .select({
          productName: products.productName,
          uom: sql<string>`(select u.code from uoms u where u.id = ${products.uomId})`,
          sku: products.sku,
          warehouseName: warehouses.name,
          quantity: stockBalances.quantity,
          stockValue: stockBalances.stockValue,
          lastMovementAt: stockBalances.lastMovementAt,
          daysSinceMovement: sql<string>`coalesce(extract(day from now() - ${stockBalances.lastMovementAt})::int, 9999)`,
        })
        .from(stockBalances)
        .innerJoin(products, eq(products.id, stockBalances.productId))
        .innerJoin(warehouses, eq(warehouses.id, stockBalances.warehouseId))
        .where(and(...c))
        .orderBy(desc(sql`coalesce(extract(day from now() - ${stockBalances.lastMovementAt})::int, 9999)`));

      return { rows: paged(rows, q), totals: sumColumns(rows, ['quantity', 'stockValue']), total: rows.length };
    },
  };
}

const slowMoving = movementAgeReport(
  'slow-moving-stock',
  'Slow Moving Stock',
  'Stock that has not moved within the chosen window.',
  90,
  'The window is configurable — set Days to 30, 60, 90, 180 or 365. Products that have never moved are included.',
);

const deadStock = movementAgeReport(
  'dead-stock',
  'Dead Stock',
  'Stock with no movement for a long period.',
  365,
  'Defaults to 365 days. Products that have never moved are included, shown as 9999 days inactive.',
);

const stockValuation: ReportSpec = {
  id: 'stock-valuation',
  name: 'Stock Valuation',
  group: 'INVENTORY',
  description: 'Stock value by warehouse at weighted-average cost.',
  note: 'Valued at weighted average, the method this system is configured for. FIFO and standard cost are not implemented.',
  permission: PERMISSIONS.STOCK_VIEW,
  filters: ['warehouseId', 'productCategoryId'],
  columns: [
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'categoryName', label: 'Category' },
    { key: 'productCount', label: 'Products', type: 'number', total: true },
    { key: 'quantity', label: 'Quantity', type: 'number', total: true },
    { key: 'stockValue', label: 'Stock Value', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(stockBalances.tenantId, tenantId)];
    if (q.warehouseId) c.push(eq(stockBalances.warehouseId, q.warehouseId));
    if (q.productCategoryId) c.push(eq(products.productCategoryId, q.productCategoryId));

    const rows = await db
      .select({
        warehouseName: warehouses.name,
        categoryName: sql<string>`coalesce(${productCategories.name}, 'Uncategorised')`,
        productCount: count(),
        quantity: sql<string>`coalesce(sum(${stockBalances.quantity}), 0)`,
        stockValue: sql<string>`coalesce(sum(${stockBalances.stockValue}), 0)`,
      })
      .from(stockBalances)
      .innerJoin(products, eq(products.id, stockBalances.productId))
      .innerJoin(warehouses, eq(warehouses.id, stockBalances.warehouseId))
      .leftJoin(productCategories, eq(productCategories.id, products.productCategoryId))
      .where(and(...c))
      .groupBy(warehouses.name, productCategories.name)
      .orderBy(desc(sql`sum(${stockBalances.stockValue})`));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['productCount', 'quantity', 'stockValue']), total: rows.length };
  },
};

const adjustmentReport: ReportSpec = {
  id: 'stock-adjustment-report',
  name: 'Stock Adjustment Report',
  group: 'INVENTORY',
  description: 'Adjustments with system quantity, counted quantity and variance.',
  permission: PERMISSIONS.STOCK_VIEW,
  filters: ['dateFrom', 'dateTo', 'warehouseId', 'status'],
  columns: [
    { key: 'adjustmentNumber', label: 'Adjustment No' },
    { key: 'adjustmentDate', label: 'Date', type: 'date' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'systemQuantity', label: 'System Qty', type: 'number' },
    { key: 'physicalQuantity', label: 'Physical Qty', type: 'number' },
    { key: 'adjustmentQuantity', label: 'Variance', type: 'number', total: true },
    { key: 'adjustmentType', label: 'Type', type: 'badge' },
    { key: 'reason', label: 'Reason', type: 'badge' },
    { key: 'lineValue', label: 'Value', type: 'money', total: true },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(stockAdjustments.tenantId, tenantId), isNull(stockAdjustments.deletedAt)];
    if (q.dateFrom) c.push(gte(stockAdjustments.adjustmentDate, q.dateFrom));
    if (q.dateTo) c.push(lte(stockAdjustments.adjustmentDate, q.dateTo));
    if (q.warehouseId) c.push(eq(stockAdjustments.warehouseId, q.warehouseId));
    if (q.status) c.push(sql`${stockAdjustments.status}::text = ${q.status}`);

    const rows = await db
      .select({
        adjustmentNumber: stockAdjustments.adjustmentNumber,
        adjustmentDate: stockAdjustments.adjustmentDate,
        warehouseName: warehouses.name,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = ${products.uomId})`,
        systemQuantity: stockAdjustmentItems.systemQuantity,
        physicalQuantity: stockAdjustmentItems.physicalQuantity,
        adjustmentQuantity: stockAdjustmentItems.adjustmentQuantity,
        adjustmentType: stockAdjustments.adjustmentType,
        reason: stockAdjustments.reason,
        lineValue: stockAdjustmentItems.lineValue,
        status: stockAdjustments.status,
      })
      .from(stockAdjustmentItems)
      .innerJoin(stockAdjustments, eq(stockAdjustments.id, stockAdjustmentItems.stockAdjustmentId))
      .innerJoin(warehouses, eq(warehouses.id, stockAdjustments.warehouseId))
      .innerJoin(products, eq(products.id, stockAdjustmentItems.productId))
      .where(and(...c))
      .orderBy(desc(stockAdjustments.adjustmentDate));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['adjustmentQuantity', 'lineValue']), total: rows.length };
  },
};

const transferReport: ReportSpec = {
  id: 'stock-transfer-report',
  name: 'Stock Transfer Report',
  group: 'INVENTORY',
  description: 'Warehouse transfers with dispatched, received and in-transit quantities.',
  permission: PERMISSIONS.STOCK_VIEW,
  filters: ['dateFrom', 'dateTo', 'status'],
  columns: [
    { key: 'transferNumber', label: 'Transfer No' },
    { key: 'transferDate', label: 'Date', type: 'date' },
    { key: 'sourceWarehouseName', label: 'Source' },
    { key: 'destinationWarehouseName', label: 'Destination' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'quantity', label: 'Quantity', type: 'number', total: true },
    { key: 'dispatchedQuantity', label: 'Dispatched', type: 'number', total: true },
    { key: 'receivedQuantity', label: 'Received', type: 'number', total: true },
    { key: 'inTransitQuantity', label: 'In Transit', type: 'number', total: true },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(stockTransfers.tenantId, tenantId), isNull(stockTransfers.deletedAt)];
    if (q.dateFrom) c.push(gte(stockTransfers.transferDate, q.dateFrom));
    if (q.dateTo) c.push(lte(stockTransfers.transferDate, q.dateTo));
    if (q.status) c.push(sql`${stockTransfers.status}::text = ${q.status}`);

    const raw = await db
      .select({
        transferNumber: stockTransfers.transferNumber,
        transferDate: stockTransfers.transferDate,
        sourceWarehouseId: stockTransfers.sourceWarehouseId,
        destinationWarehouseId: stockTransfers.destinationWarehouseId,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = ${products.uomId})`,
        quantity: stockTransferItems.quantity,
        dispatchedQuantity: stockTransferItems.dispatchedQuantity,
        receivedQuantity: stockTransferItems.receivedQuantity,
        inTransitQuantity: sql<string>`${stockTransferItems.dispatchedQuantity} - ${stockTransferItems.receivedQuantity}`,
        status: stockTransfers.status,
      })
      .from(stockTransferItems)
      .innerJoin(stockTransfers, eq(stockTransfers.id, stockTransferItems.stockTransferId))
      .innerJoin(products, eq(products.id, stockTransferItems.productId))
      .where(and(...c))
      .orderBy(desc(stockTransfers.transferDate));

    // Both warehouse names come from one lookup — two aliased joins would collide.
    const names = await db
      .select({ id: warehouses.id, name: warehouses.name })
      .from(warehouses)
      .where(eq(warehouses.tenantId, tenantId));
    const nameById = new Map(names.map((w) => [w.id, w.name]));

    const rows = raw.map((r) => ({
      ...r,
      sourceWarehouseName: nameById.get(r.sourceWarehouseId) ?? '—',
      destinationWarehouseName: nameById.get(r.destinationWarehouseId) ?? '—',
    }));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['quantity', 'dispatchedQuantity', 'receivedQuantity', 'inTransitQuantity']),
      total: rows.length,
    };
  },
};

const openingStockReport: ReportSpec = {
  id: 'opening-stock-report',
  name: 'Opening Stock',
  group: 'INVENTORY',
  description: 'Opening balances seeded per warehouse and financial year.',
  permission: PERMISSIONS.STOCK_VIEW,
  filters: ['warehouseId', 'status'],
  columns: [
    { key: 'openingNumber', label: 'Opening No' },
    { key: 'openingDate', label: 'Date', type: 'date' },
    { key: 'financialYear', label: 'Financial Year' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'totalQuantity', label: 'Quantity', type: 'number', total: true },
    { key: 'totalValue', label: 'Value', type: 'money', total: true },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(openingStocks.tenantId, tenantId), isNull(openingStocks.deletedAt)];
    if (q.warehouseId) c.push(eq(openingStocks.warehouseId, q.warehouseId));
    if (q.status) c.push(sql`${openingStocks.status}::text = ${q.status}`);

    const rows = await db
      .select({
        openingNumber: openingStocks.openingNumber,
        openingDate: openingStocks.openingDate,
        financialYear: openingStocks.financialYear,
        warehouseName: warehouses.name,
        totalQuantity: openingStocks.totalQuantity,
        totalValue: openingStocks.totalValue,
        status: openingStocks.status,
      })
      .from(openingStocks)
      .innerJoin(warehouses, eq(warehouses.id, openingStocks.warehouseId))
      .where(and(...c))
      .orderBy(desc(openingStocks.openingDate));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['totalQuantity', 'totalValue']), total: rows.length };
  },
};

const warehouseStock: ReportSpec = {
  id: 'warehouse-stock',
  name: 'Warehouse Stock',
  group: 'INVENTORY',
  description: 'Stock totals per warehouse, including goods in transit.',
  permission: PERMISSIONS.STOCK_VIEW,
  filters: ['warehouseId'],
  columns: [
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'productCount', label: 'Products', type: 'number', total: true },
    { key: 'quantity', label: 'Available', type: 'number', total: true },
    { key: 'reservedQuantity', label: 'Reserved', type: 'number', total: true },
    { key: 'inTransitQuantity', label: 'In Transit', type: 'number', total: true },
    { key: 'stockValue', label: 'Stock Value', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(stockBalances.tenantId, tenantId)];
    if (q.warehouseId) c.push(eq(stockBalances.warehouseId, q.warehouseId));

    const rows = await db
      .select({
        warehouseName: warehouses.name,
        productCount: count(),
        quantity: sql<string>`coalesce(sum(${stockBalances.quantity}), 0)`,
        reservedQuantity: sql<string>`coalesce(sum(${stockBalances.reservedQuantity}), 0)`,
        inTransitQuantity: sql<string>`coalesce(sum(${stockBalances.inTransitQuantity}), 0)`,
        stockValue: sql<string>`coalesce(sum(${stockBalances.stockValue}), 0)`,
      })
      .from(stockBalances)
      .innerJoin(warehouses, eq(warehouses.id, stockBalances.warehouseId))
      .where(and(...c))
      .groupBy(warehouses.name)
      .orderBy(desc(sql`sum(${stockBalances.stockValue})`));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['productCount', 'quantity', 'reservedQuantity', 'inTransitQuantity', 'stockValue']),
      total: rows.length,
    };
  },
};

/* ---------------------- Batch / serial reports ---------------------- */

const batchStock: ReportSpec = {
  id: 'batch-stock',
  name: 'Batch Stock',
  group: 'INVENTORY',
  description: 'Batches on hand with received, available and expiry detail.',
  permission: PERMISSIONS.BATCH_VIEW,
  filters: ['productId', 'warehouseId', 'search'],
  columns: [
    { key: 'batchNumber', label: 'Batch Number' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'sku', label: 'SKU' },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'grnNumber', label: 'GRN' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'manufacturingDate', label: 'Mfg Date', type: 'date' },
    { key: 'expiryDate', label: 'Expiry', type: 'date' },
    { key: 'receivedQuantity', label: 'Received', type: 'number', total: true },
    { key: 'availableQuantity', label: 'Available', type: 'number', total: true },
    { key: 'stockValue', label: 'Value', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(batches.tenantId, tenantId)];
    if (q.productId) c.push(eq(batches.productId, q.productId));
    if (q.warehouseId) c.push(eq(batches.warehouseId, q.warehouseId));
    if (q.search) c.push(ilike(batches.batchNumber, `%${q.search}%`));

    const rows = await db
      .select({
        batchNumber: batches.batchNumber,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = ${products.uomId})`,
        sku: products.sku,
        supplierName: suppliers.supplierName,
        grnNumber: goodsReceiptNotes.grnNumber,
        warehouseName: warehouses.name,
        manufacturingDate: batches.manufacturingDate,
        expiryDate: batches.expiryDate,
        receivedQuantity: batches.receivedQuantity,
        availableQuantity: batches.availableQuantity,
        stockValue: sql<string>`round(${batches.availableQuantity} * ${batches.unitCost}, 2)`,
      })
      .from(batches)
      .innerJoin(products, eq(products.id, batches.productId))
      .leftJoin(suppliers, eq(suppliers.id, batches.supplierId))
      .leftJoin(goodsReceiptNotes, eq(goodsReceiptNotes.id, batches.grnId))
      .leftJoin(warehouses, eq(warehouses.id, batches.warehouseId))
      .where(and(...c))
      .orderBy(asc(batches.expiryDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['receivedQuantity', 'availableQuantity', 'stockValue']),
      total: rows.length,
    };
  },
};

/** Expiring-soon and already-expired differ only by the date predicate. */
function expiryReport(id: string, name: string, description: string, expired: boolean, note: string): ReportSpec {
  return {
    id,
    name,
    group: 'INVENTORY',
    description,
    note,
    permission: PERMISSIONS.BATCH_VIEW,
    filters: ['productId', 'warehouseId'],
    columns: [
      { key: 'batchNumber', label: 'Batch' },
      { key: 'productName', label: 'Product' },
      { key: 'uom', label: 'Unit' },
      { key: 'sku', label: 'SKU' },
      { key: 'warehouseName', label: 'Warehouse' },
      { key: 'manufacturingDate', label: 'Mfg Date', type: 'date' },
      { key: 'expiryDate', label: 'Expiry Date', type: 'date' },
      { key: 'daysRemaining', label: expired ? 'Days Expired' : 'Days Remaining', type: 'number' },
      { key: 'availableQuantity', label: 'Available Qty', type: 'number', total: true },
      { key: 'stockValue', label: 'Stock Value', type: 'money', total: true },
    ],
    async run(tenantId, q) {
      const days = q.days ?? 30;
      const c: SQL[] = [
        eq(batches.tenantId, tenantId),
        // Only stock still on hand can expire in any meaningful sense.
        sql`${batches.availableQuantity} > 0`,
        sql`${batches.expiryDate} is not null`,
        expired
          ? sql`${batches.expiryDate} < current_date`
          : sql`${batches.expiryDate} >= current_date and ${batches.expiryDate} <= current_date + (${days} || ' days')::interval`,
      ];
      if (q.productId) c.push(eq(batches.productId, q.productId));
      if (q.warehouseId) c.push(eq(batches.warehouseId, q.warehouseId));

      const rows = await db
        .select({
          batchNumber: batches.batchNumber,
          productName: products.productName,
          uom: sql<string>`(select u.code from uoms u where u.id = ${products.uomId})`,
          sku: products.sku,
          warehouseName: warehouses.name,
          manufacturingDate: batches.manufacturingDate,
          expiryDate: batches.expiryDate,
          daysRemaining: expired
            ? sql<string>`current_date - ${batches.expiryDate}`
            : sql<string>`${batches.expiryDate} - current_date`,
          availableQuantity: batches.availableQuantity,
          stockValue: sql<string>`round(${batches.availableQuantity} * ${batches.unitCost}, 2)`,
        })
        .from(batches)
        .innerJoin(products, eq(products.id, batches.productId))
        .leftJoin(warehouses, eq(warehouses.id, batches.warehouseId))
        .where(and(...c))
        .orderBy(asc(batches.expiryDate));

      return { rows: paged(rows, q), totals: sumColumns(rows, ['availableQuantity', 'stockValue']), total: rows.length };
    },
  };
}

const expiryStock = expiryReport(
  'expiry-stock',
  'Expiring Stock',
  'Batches approaching their expiry date.',
  false,
  'Window is configurable — set Days to 7, 30, 60 or 90. Only batches with stock still on hand are listed.',
);

const expiredStock = expiryReport(
  'expired-stock',
  'Expired Stock',
  'Batches past their expiry date that still hold stock.',
  true,
  'These should be written off with a stock adjustment (reason: Expired). Only batches with stock still on hand are listed.',
);

const serialStock: ReportSpec = {
  id: 'serial-number-stock',
  name: 'Serial Number Stock',
  group: 'INVENTORY',
  description: 'Every serialised unit with its current location and status.',
  permission: PERMISSIONS.SERIAL_VIEW,
  filters: ['productId', 'warehouseId', 'status', 'search'],
  columns: [
    { key: 'serialNumber', label: 'Serial Number' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'sku', label: 'SKU' },
    { key: 'batchNumber', label: 'Batch' },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'grnNumber', label: 'GRN' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'purchaseDate', label: 'Purchase Date', type: 'date' },
    { key: 'unitCost', label: 'Unit Cost', type: 'money', total: true },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(serialNumbers.tenantId, tenantId)];
    if (q.productId) c.push(eq(serialNumbers.productId, q.productId));
    if (q.warehouseId) c.push(eq(serialNumbers.warehouseId, q.warehouseId));
    if (q.status) c.push(sql`${serialNumbers.status}::text = ${q.status}`);
    if (q.search) c.push(ilike(serialNumbers.serialNumber, `%${q.search}%`));

    const rows = await db
      .select({
        serialNumber: serialNumbers.serialNumber,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = ${products.uomId})`,
        sku: products.sku,
        batchNumber: batches.batchNumber,
        supplierName: suppliers.supplierName,
        grnNumber: goodsReceiptNotes.grnNumber,
        warehouseName: warehouses.name,
        purchaseDate: serialNumbers.purchaseDate,
        unitCost: serialNumbers.unitCost,
        status: serialNumbers.status,
      })
      .from(serialNumbers)
      .innerJoin(products, eq(products.id, serialNumbers.productId))
      .leftJoin(batches, eq(batches.id, serialNumbers.batchId))
      .leftJoin(suppliers, eq(suppliers.id, serialNumbers.supplierId))
      .leftJoin(goodsReceiptNotes, eq(goodsReceiptNotes.id, serialNumbers.grnId))
      .leftJoin(warehouses, eq(warehouses.id, serialNumbers.warehouseId))
      .where(and(...c))
      .orderBy(desc(serialNumbers.createdAt));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['unitCost']), total: rows.length };
  },
};

const physicalCountVariance: ReportSpec = {
  id: 'physical-count-variance',
  name: 'Physical Stock Variance',
  group: 'INVENTORY',
  description: 'Counted quantity against the system quantity frozen when each count sheet was opened.',
  permission: PERMISSIONS.STOCK_COUNT_VIEW,
  filters: ['dateFrom', 'dateTo', 'warehouseId', 'status'],
  columns: [
    { key: 'countNumber', label: 'Count No' },
    { key: 'countDate', label: 'Date', type: 'date' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'sku', label: 'SKU' },
    { key: 'systemQuantity', label: 'System Qty', type: 'number', total: true },
    { key: 'countedQuantity', label: 'Counted Qty', type: 'number', total: true },
    { key: 'varianceQuantity', label: 'Variance', type: 'number', total: true },
    { key: 'unitCost', label: 'Unit Cost', type: 'money' },
    { key: 'varianceValue', label: 'Variance Value', type: 'money', total: true },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(stockCounts.tenantId, tenantId), isNull(stockCounts.deletedAt)];
    if (q.dateFrom) c.push(gte(stockCounts.countDate, q.dateFrom));
    if (q.dateTo) c.push(lte(stockCounts.countDate, q.dateTo));
    if (q.warehouseId) c.push(eq(stockCounts.warehouseId, q.warehouseId));
    if (q.status) c.push(sql`${stockCounts.status}::text = ${q.status}`);

    const rows = await db
      .select({
        countNumber: stockCounts.countNumber,
        countDate: stockCounts.countDate,
        warehouseName: warehouses.name,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = ${products.uomId})`,
        sku: products.sku,
        systemQuantity: stockCountItems.systemQuantity,
        countedQuantity: stockCountItems.countedQuantity,
        varianceQuantity: stockCountItems.varianceQuantity,
        unitCost: stockCountItems.unitCost,
        varianceValue: stockCountItems.varianceValue,
        status: stockCounts.status,
      })
      .from(stockCountItems)
      .innerJoin(stockCounts, eq(stockCounts.id, stockCountItems.stockCountId))
      .innerJoin(warehouses, eq(warehouses.id, stockCounts.warehouseId))
      .innerJoin(products, eq(products.id, stockCountItems.productId))
      .where(and(...c))
      .orderBy(desc(stockCounts.countDate), asc(stockCountItems.lineNumber));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['systemQuantity', 'countedQuantity', 'varianceQuantity', 'varianceValue']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */

const SPECS: ReportSpec[] = [
  ...CRM_REPORT_SPECS,
  ...MARKETING_REPORT_SPECS,
  ...SALES_REPORT_SPECS,
  ...COMMERCIAL_REPORT_SPECS,
  ...HR_REPORT_SPECS,
  purchaseRegister,
  invoiceRegister,
  purchaseOrderReport,
  pendingPurchaseOrders,
  supplierPurchase,
  productPurchase,
  purchaseTax,
  grnReport,
  purchaseReturnReport,
  supplierOutstanding,
  stockSummary,
  stockLedgerReport,
  stockValuation,
  warehouseStock,
  lowStock,
  outOfStock,
  overstock,
  slowMoving,
  deadStock,
  adjustmentReport,
  physicalCountVariance,
  transferReport,
  openingStockReport,
  batchStock,
  expiryStock,
  expiredStock,
  serialStock,
];

const BY_ID = new Map(SPECS.map((spec) => [spec.id, spec]));

export function getReportSpec(id: string): ReportSpec | undefined {
  return BY_ID.get(id);
}

/** Catalogue for the reports menu — definition only, no query functions. */
export function listReportDefinitions() {
  return SPECS.map(({ run: _run, permission: _permission, ...definition }) => definition);
}
