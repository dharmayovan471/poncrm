import { and, desc, eq, gte, ilike, isNull, lte, sql, type SQL } from 'drizzle-orm';
import { PERMISSIONS } from '@pon/shared';
import {
  customerDivisions,
  customers,
  db,
  deliveries,
  deliveryItems,
  products,
  quotationItems,
  quotations,
  saleOrderItems,
  saleOrders,
  salesInvoiceItems,
  salesInvoicePayments,
  salesInvoices,
  salesTeams,
  warehouses,
} from '../../db';
import type { ReportSpec } from './report-registry';

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const paged = <T>(rows: T[], query: { page: number; pageSize: number }) =>
  rows.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);

function sumColumns(rows: Record<string, unknown>[], keys: string[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const key of keys) {
    totals[key] = Math.round(rows.reduce((sum, row) => sum + num(row[key]), 0) * 10000) / 10000;
  }
  return totals;
}

/**
 * Committed sale orders — drafts and cancellations are not sales, the same
 * rule the Sales Dashboard applies, so a report and the dashboard can never
 * disagree about what counts.
 */
function committedOrderConditions(tenantId: string, q: { dateFrom?: string; dateTo?: string; customerId?: string; warehouseId?: string; salesTeamId?: string; search?: string }): SQL[] {
  const c: SQL[] = [
    eq(saleOrders.tenantId, tenantId),
    isNull(saleOrders.deletedAt),
    sql`${saleOrders.status} not in ('DRAFT', 'CANCELLED')`,
  ];
  if (q.dateFrom) c.push(gte(saleOrders.orderDate, q.dateFrom));
  if (q.dateTo) c.push(lte(saleOrders.orderDate, q.dateTo));
  if (q.customerId) c.push(eq(saleOrders.customerId, q.customerId));
  if (q.warehouseId) c.push(eq(saleOrders.warehouseId, q.warehouseId));
  if (q.salesTeamId) c.push(eq(saleOrders.salesTeamId, q.salesTeamId));
  if (q.search) c.push(ilike(saleOrders.orderNumber, `%${q.search}%`));
  return c;
}

/* ------------------------------------------------------------------ */
/* 1. Sales Register — every invoiced line                             */
/* ------------------------------------------------------------------ */

const salesRegister: ReportSpec = {
  id: 'sales-register',
  name: 'Sales Register',
  group: 'SALES',
  description: 'Every sales invoice line with its tax and net amount.',
  permission: PERMISSIONS.SI_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId', 'search'],
  columns: [
    { key: 'invoiceNumber', label: 'Invoice No' },
    { key: 'invoiceDate', label: 'Invoice Date', type: 'date' },
    { key: 'customerName', label: 'Customer' },
    { key: 'orderNumber', label: 'Sale Order' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'quantity', label: 'Qty', type: 'number', total: true },
    { key: 'unitRate', label: 'Rate', type: 'money' },
    { key: 'discountAmount', label: 'Discount', type: 'money', total: true },
    { key: 'taxAmount', label: 'Tax', type: 'money', total: true },
    { key: 'lineTotal', label: 'Net Amount', type: 'money', total: true },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(salesInvoices.tenantId, tenantId), isNull(salesInvoices.deletedAt)];
    if (q.dateFrom) c.push(gte(salesInvoices.invoiceDate, q.dateFrom));
    if (q.dateTo) c.push(lte(salesInvoices.invoiceDate, q.dateTo));
    if (q.customerId) c.push(eq(salesInvoices.customerId, q.customerId));
    if (q.search) c.push(ilike(salesInvoices.invoiceNumber, `%${q.search}%`));

    const rows = await db
      .select({
        invoiceNumber: salesInvoices.invoiceNumber,
        invoiceDate: salesInvoices.invoiceDate,
        customerName: customers.customerName,
        orderNumber: saleOrders.orderNumber,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = coalesce(${products.salesUomId}, ${products.uomId}))`,
        quantity: salesInvoiceItems.quantity,
        unitRate: salesInvoiceItems.unitRate,
        discountAmount: salesInvoiceItems.discountAmount,
        taxAmount: salesInvoiceItems.taxAmount,
        lineTotal: salesInvoiceItems.lineTotal,
        status: salesInvoices.status,
      })
      .from(salesInvoiceItems)
      .innerJoin(salesInvoices, eq(salesInvoices.id, salesInvoiceItems.salesInvoiceId))
      .innerJoin(customers, eq(customers.id, salesInvoices.customerId))
      .innerJoin(saleOrders, eq(saleOrders.id, salesInvoices.saleOrderId))
      .innerJoin(products, eq(products.id, salesInvoiceItems.productId))
      .where(and(...c))
      .orderBy(desc(salesInvoices.invoiceDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['quantity', 'discountAmount', 'taxAmount', 'lineTotal']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 2. Sale Order Register                                              */
/* ------------------------------------------------------------------ */

const saleOrderRegister: ReportSpec = {
  id: 'sale-order-register',
  name: 'Sale Order Register',
  group: 'SALES',
  description: 'Committed sale orders with their fulfilment position.',
  permission: PERMISSIONS.SO_VIEW,
  note: 'Drafts and cancelled orders are excluded — neither is a committed sale.',
  filters: ['dateFrom', 'dateTo', 'customerId', 'warehouseId', 'salesTeamId', 'status', 'search'],
  columns: [
    { key: 'orderNumber', label: 'Order No' },
    { key: 'orderDate', label: 'Order Date', type: 'date' },
    { key: 'customerName', label: 'Customer' },
    { key: 'divisionName', label: 'Division' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'expectedDeliveryDate', label: 'Expected Delivery', type: 'date' },
    { key: 'orderedQuantity', label: 'Ordered', type: 'number', total: true },
    { key: 'dispatchedQuantity', label: 'Dispatched', type: 'number', total: true },
    { key: 'pendingQuantity', label: 'Pending', type: 'number', total: true },
    { key: 'grandTotal', label: 'Order Value', type: 'money', total: true },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c = committedOrderConditions(tenantId, q);
    if (q.status) c.push(sql`${saleOrders.status} = ${q.status}`);

    const rows = await db
      .select({
        orderNumber: saleOrders.orderNumber,
        orderDate: saleOrders.orderDate,
        customerName: customers.customerName,
        divisionName: customerDivisions.divisionName,
        warehouseName: warehouses.name,
        expectedDeliveryDate: saleOrders.expectedDeliveryDate,
        orderedQuantity: sql<string>`coalesce((select sum(soi.quantity) from sale_order_items soi where soi.sale_order_id = ${saleOrders.id}), 0)`,
        dispatchedQuantity: sql<string>`coalesce((select sum(soi.dispatched_quantity) from sale_order_items soi where soi.sale_order_id = ${saleOrders.id}), 0)`,
        pendingQuantity: sql<string>`coalesce((select sum(soi.quantity - soi.dispatched_quantity) from sale_order_items soi where soi.sale_order_id = ${saleOrders.id}), 0)`,
        grandTotal: saleOrders.grandTotal,
        status: saleOrders.status,
      })
      .from(saleOrders)
      .innerJoin(customers, eq(customers.id, saleOrders.customerId))
      .innerJoin(warehouses, eq(warehouses.id, saleOrders.warehouseId))
      .leftJoin(customerDivisions, eq(customerDivisions.id, saleOrders.divisionId))
      .where(and(...c))
      .orderBy(desc(saleOrders.orderDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['orderedQuantity', 'dispatchedQuantity', 'pendingQuantity', 'grandTotal']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 3. Quotation Register                                               */
/* ------------------------------------------------------------------ */

const quotationRegister: ReportSpec = {
  id: 'quotation-register',
  name: 'Quotation Register',
  group: 'SALES',
  description: 'Every quotation raised, with its outcome.',
  permission: PERMISSIONS.QUOTATION_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId', 'status', 'search'],
  columns: [
    { key: 'quotationNumber', label: 'Quotation No' },
    { key: 'quotationDate', label: 'Date', type: 'date' },
    { key: 'validUntil', label: 'Valid Until', type: 'date' },
    { key: 'customerName', label: 'Customer' },
    { key: 'subtotal', label: 'Subtotal', type: 'money', total: true },
    { key: 'taxAmount', label: 'Tax', type: 'money', total: true },
    { key: 'grandTotal', label: 'Quoted Value', type: 'money', total: true },
    { key: 'status', label: 'Status', type: 'status' },
    { key: 'convertedTo', label: 'Converted To' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(quotations.tenantId, tenantId), isNull(quotations.deletedAt)];
    if (q.dateFrom) c.push(gte(quotations.quotationDate, q.dateFrom));
    if (q.dateTo) c.push(lte(quotations.quotationDate, q.dateTo));
    if (q.customerId) c.push(eq(quotations.customerId, q.customerId));
    if (q.status) c.push(sql`${quotations.status} = ${q.status}`);
    if (q.search) c.push(ilike(quotations.quotationNumber, `%${q.search}%`));

    const rows = await db
      .select({
        quotationNumber: quotations.quotationNumber,
        quotationDate: quotations.quotationDate,
        validUntil: quotations.validUntil,
        customerName: customers.customerName,
        subtotal: quotations.subtotal,
        taxAmount: quotations.taxAmount,
        grandTotal: quotations.grandTotal,
        status: quotations.status,
        convertedTo: sql<string>`coalesce((select so.order_number from sale_orders so where so.id = ${quotations.convertedToSaleOrderId}), '')`,
      })
      .from(quotations)
      .innerJoin(customers, eq(customers.id, quotations.customerId))
      .where(and(...c))
      .orderBy(desc(quotations.quotationDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['subtotal', 'taxAmount', 'grandTotal']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 4. Delivery / Dispatch Register                                     */
/* ------------------------------------------------------------------ */

const deliveryRegister: ReportSpec = {
  id: 'delivery-register',
  name: 'Delivery Register',
  group: 'SALES',
  description: 'Every posted delivery line, with transport details.',
  permission: PERMISSIONS.DELIVERY_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId', 'warehouseId', 'search'],
  columns: [
    { key: 'deliveryNumber', label: 'Delivery No' },
    { key: 'deliveryDate', label: 'Date', type: 'date' },
    { key: 'orderNumber', label: 'Sale Order' },
    { key: 'customerName', label: 'Customer' },
    { key: 'warehouseName', label: 'Dispatched From' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'deliveredQuantity', label: 'Delivered', type: 'number', total: true },
    { key: 'unitRate', label: 'Rate', type: 'money' },
    { key: 'lineValue', label: 'Value', type: 'money', total: true },
    { key: 'trackingNumber', label: 'Tracking' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [
      eq(deliveries.tenantId, tenantId),
      isNull(deliveries.deletedAt),
      eq(deliveries.status, 'POSTED'),
    ];
    if (q.dateFrom) c.push(gte(deliveries.deliveryDate, q.dateFrom));
    if (q.dateTo) c.push(lte(deliveries.deliveryDate, q.dateTo));
    if (q.warehouseId) c.push(eq(deliveries.warehouseId, q.warehouseId));
    if (q.customerId) c.push(eq(saleOrders.customerId, q.customerId));
    if (q.search) c.push(ilike(deliveries.deliveryNumber, `%${q.search}%`));

    const rows = await db
      .select({
        deliveryNumber: deliveries.deliveryNumber,
        deliveryDate: deliveries.deliveryDate,
        orderNumber: saleOrders.orderNumber,
        customerName: customers.customerName,
        warehouseName: warehouses.name,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = coalesce(${products.salesUomId}, ${products.uomId}))`,
        deliveredQuantity: deliveryItems.deliveredQuantity,
        unitRate: deliveryItems.unitRate,
        lineValue: deliveryItems.lineValue,
        trackingNumber: deliveries.trackingNumber,
      })
      .from(deliveryItems)
      .innerJoin(deliveries, eq(deliveries.id, deliveryItems.deliveryId))
      .innerJoin(saleOrders, eq(saleOrders.id, deliveries.saleOrderId))
      .innerJoin(customers, eq(customers.id, saleOrders.customerId))
      .innerJoin(warehouses, eq(warehouses.id, deliveries.warehouseId))
      .innerJoin(products, eq(products.id, deliveryItems.productId))
      .where(and(...c))
      .orderBy(desc(deliveries.deliveryDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['deliveredQuantity', 'lineValue']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 5. Customer Outstanding (receivables)                               */
/* ------------------------------------------------------------------ */

const customerOutstanding: ReportSpec = {
  id: 'customer-outstanding',
  name: 'Customer Outstanding',
  group: 'SALES',
  description: 'Unpaid balance per live sales invoice, with age.',
  permission: PERMISSIONS.SI_VIEW,
  note: 'Draft and cancelled invoices are excluded — neither is money owed.',
  filters: ['dateFrom', 'dateTo', 'customerId', 'search'],
  columns: [
    { key: 'invoiceNumber', label: 'Invoice No' },
    { key: 'invoiceDate', label: 'Invoice Date', type: 'date' },
    { key: 'dueDate', label: 'Due Date', type: 'date' },
    { key: 'customerName', label: 'Customer' },
    { key: 'invoiceTotal', label: 'Invoice Total', type: 'money', total: true },
    { key: 'paidAmount', label: 'Paid', type: 'money', total: true },
    { key: 'outstanding', label: 'Outstanding', type: 'money', total: true },
    { key: 'daysOverdue', label: 'Days Overdue', type: 'number' },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const outstanding = sql`${salesInvoices.invoiceTotal} - ${salesInvoices.paidAmount}`;
    const c: SQL[] = [
      eq(salesInvoices.tenantId, tenantId),
      isNull(salesInvoices.deletedAt),
      sql`${salesInvoices.status} not in ('DRAFT', 'CANCELLED')`,
      sql`${outstanding} > 0`,
    ];
    if (q.dateFrom) c.push(gte(salesInvoices.invoiceDate, q.dateFrom));
    if (q.dateTo) c.push(lte(salesInvoices.invoiceDate, q.dateTo));
    if (q.customerId) c.push(eq(salesInvoices.customerId, q.customerId));
    if (q.search) c.push(ilike(salesInvoices.invoiceNumber, `%${q.search}%`));

    const rows = await db
      .select({
        invoiceNumber: salesInvoices.invoiceNumber,
        invoiceDate: salesInvoices.invoiceDate,
        dueDate: salesInvoices.dueDate,
        customerName: customers.customerName,
        invoiceTotal: salesInvoices.invoiceTotal,
        paidAmount: salesInvoices.paidAmount,
        outstanding: sql<string>`round(${outstanding}, 2)`,
        // Null due date means no agreed date, which is not the same as "not overdue".
        daysOverdue: sql<string>`case when ${salesInvoices.dueDate} is null then 0
          else greatest(0, (current_date - ${salesInvoices.dueDate})::int) end`,
        status: salesInvoices.status,
      })
      .from(salesInvoices)
      .innerJoin(customers, eq(customers.id, salesInvoices.customerId))
      .where(and(...c))
      .orderBy(desc(salesInvoices.invoiceDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['invoiceTotal', 'paidAmount', 'outstanding']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 6. Collections (payments received)                                  */
/* ------------------------------------------------------------------ */

const collectionReport: ReportSpec = {
  id: 'sales-collections',
  name: 'Collections',
  group: 'SALES',
  description: 'Every payment received against a sales invoice.',
  permission: PERMISSIONS.SI_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId', 'search'],
  columns: [
    { key: 'paymentDate', label: 'Payment Date', type: 'date' },
    { key: 'invoiceNumber', label: 'Invoice No' },
    { key: 'customerName', label: 'Customer' },
    { key: 'method', label: 'Method', type: 'badge' },
    { key: 'referenceNumber', label: 'Reference' },
    { key: 'amount', label: 'Amount', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(salesInvoicePayments.tenantId, tenantId)];
    if (q.dateFrom) c.push(gte(salesInvoicePayments.paymentDate, q.dateFrom));
    if (q.dateTo) c.push(lte(salesInvoicePayments.paymentDate, q.dateTo));
    if (q.customerId) c.push(eq(salesInvoices.customerId, q.customerId));
    if (q.search) c.push(ilike(salesInvoices.invoiceNumber, `%${q.search}%`));

    const rows = await db
      .select({
        paymentDate: salesInvoicePayments.paymentDate,
        invoiceNumber: salesInvoices.invoiceNumber,
        customerName: customers.customerName,
        method: salesInvoicePayments.method,
        referenceNumber: salesInvoicePayments.referenceNumber,
        amount: salesInvoicePayments.amount,
      })
      .from(salesInvoicePayments)
      .innerJoin(salesInvoices, eq(salesInvoices.id, salesInvoicePayments.salesInvoiceId))
      .innerJoin(customers, eq(customers.id, salesInvoices.customerId))
      .where(and(...c))
      .orderBy(desc(salesInvoicePayments.paymentDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['amount']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 7. Product-wise sales                                               */
/* ------------------------------------------------------------------ */

const productWiseSales: ReportSpec = {
  id: 'product-wise-sales',
  name: 'Product-wise Sales',
  group: 'SALES',
  description: 'Ordered quantity and value rolled up by product.',
  permission: PERMISSIONS.SO_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId', 'warehouseId', 'salesTeamId', 'productId'],
  columns: [
    { key: 'productCode', label: 'Product Code' },
    { key: 'mpnNumber', label: 'MPN No' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'orderCount', label: 'Orders', type: 'number', total: true },
    { key: 'quantity', label: 'Qty Ordered', type: 'number', total: true },
    { key: 'dispatchedQuantity', label: 'Qty Dispatched', type: 'number', total: true },
    { key: 'lineTotal', label: 'Value', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c = committedOrderConditions(tenantId, q);
    if (q.productId) c.push(eq(saleOrderItems.productId, q.productId));

    const rows = await db
      .select({
        productCode: products.productCode,
        mpnNumber: products.mpnNumber,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = coalesce(${products.salesUomId}, ${products.uomId}))`,
        orderCount: sql<string>`count(distinct ${saleOrders.id})`,
        quantity: sql<string>`coalesce(sum(${saleOrderItems.quantity}), 0)`,
        dispatchedQuantity: sql<string>`coalesce(sum(${saleOrderItems.dispatchedQuantity}), 0)`,
        lineTotal: sql<string>`coalesce(sum(${saleOrderItems.lineTotal}), 0)`,
      })
      .from(saleOrderItems)
      .innerJoin(saleOrders, eq(saleOrders.id, saleOrderItems.saleOrderId))
      .innerJoin(products, eq(products.id, saleOrderItems.productId))
      .where(and(...c))
      .groupBy(products.id, products.productCode, products.mpnNumber, products.productName)
      .orderBy(desc(sql`coalesce(sum(${saleOrderItems.lineTotal}), 0)`));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['orderCount', 'quantity', 'dispatchedQuantity', 'lineTotal']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 8. Customer-wise sales                                              */
/* ------------------------------------------------------------------ */

const customerWiseSales: ReportSpec = {
  id: 'customer-wise-sales',
  name: 'Customer-wise Sales',
  group: 'SALES',
  description: 'Order count and value rolled up by customer, with what is still owed.',
  permission: PERMISSIONS.SO_VIEW,
  filters: ['dateFrom', 'dateTo', 'salesTeamId', 'warehouseId'],
  columns: [
    { key: 'customerCode', label: 'Code' },
    { key: 'customerName', label: 'Customer' },
    { key: 'orderCount', label: 'Orders', type: 'number', total: true },
    { key: 'orderValue', label: 'Order Value', type: 'money', total: true },
    { key: 'outstanding', label: 'Outstanding', type: 'money', total: true },
  ],
  async run(tenantId, q) {
    const c = committedOrderConditions(tenantId, q);

    const rows = await db
      .select({
        customerCode: customers.customerCode,
        customerName: customers.customerName,
        orderCount: sql<string>`count(distinct ${saleOrders.id})`,
        orderValue: sql<string>`coalesce(sum(${saleOrders.grandTotal}), 0)`,
        // Correlated on the real table name: this query has joins, but the
        // subquery must resolve to the OUTER customer row.
        outstanding: sql<string>`coalesce((
          select round(sum(si.invoice_total - si.paid_amount), 2) from sales_invoices si
          where si.customer_id = customers.id and si.deleted_at is null
            and si.status not in ('DRAFT','CANCELLED') and si.invoice_total - si.paid_amount > 0
        ), 0)`,
      })
      .from(saleOrders)
      .innerJoin(customers, eq(customers.id, saleOrders.customerId))
      .where(and(...c))
      .groupBy(customers.id, customers.customerCode, customers.customerName)
      .orderBy(desc(sql`coalesce(sum(${saleOrders.grandTotal}), 0)`));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['orderCount', 'orderValue', 'outstanding']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 9. Sales team performance                                           */
/* ------------------------------------------------------------------ */

const salesTeamPerformance: ReportSpec = {
  id: 'sales-team-performance',
  name: 'Sales Team Performance',
  group: 'SALES',
  description: 'Order count and value by sales team.',
  permission: PERMISSIONS.SO_VIEW,
  note: 'Team-level. Sale orders record a sales team, not an individual salesperson, so a per-person split would not be real data.',
  filters: ['dateFrom', 'dateTo', 'warehouseId'],
  columns: [
    { key: 'teamName', label: 'Sales Team' },
    { key: 'orderCount', label: 'Orders', type: 'number', total: true },
    { key: 'orderValue', label: 'Order Value', type: 'money', total: true },
    { key: 'averageOrderValue', label: 'Avg Order Value', type: 'money' },
  ],
  async run(tenantId, q) {
    const c = committedOrderConditions(tenantId, q);

    const rows = await db
      .select({
        teamName: salesTeams.name,
        orderCount: sql<string>`count(distinct ${saleOrders.id})`,
        orderValue: sql<string>`coalesce(sum(${saleOrders.grandTotal}), 0)`,
        averageOrderValue: sql<string>`round(coalesce(avg(${saleOrders.grandTotal}), 0), 2)`,
      })
      .from(saleOrders)
      .innerJoin(salesTeams, eq(salesTeams.id, saleOrders.salesTeamId))
      .where(and(...c))
      .groupBy(salesTeams.id, salesTeams.name)
      .orderBy(desc(sql`coalesce(sum(${saleOrders.grandTotal}), 0)`));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['orderCount', 'orderValue']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 10. Pending deliveries (order backlog)                              */
/* ------------------------------------------------------------------ */

const pendingDeliveries: ReportSpec = {
  id: 'pending-deliveries',
  name: 'Pending Deliveries',
  group: 'SALES',
  description: 'Confirmed order lines still awaiting dispatch, with how late they are.',
  permission: PERMISSIONS.SO_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId', 'warehouseId', 'salesTeamId'],
  columns: [
    { key: 'orderNumber', label: 'Order No' },
    { key: 'orderDate', label: 'Order Date', type: 'date' },
    { key: 'customerName', label: 'Customer' },
    { key: 'productName', label: 'Product' },
    { key: 'uom', label: 'Unit' },
    { key: 'quantity', label: 'Ordered', type: 'number', total: true },
    { key: 'dispatchedQuantity', label: 'Dispatched', type: 'number', total: true },
    { key: 'pendingQuantity', label: 'Pending', type: 'number', total: true },
    { key: 'expectedDeliveryDate', label: 'Expected', type: 'date' },
    { key: 'daysOverdue', label: 'Days Overdue', type: 'number' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [
      eq(saleOrders.tenantId, tenantId),
      isNull(saleOrders.deletedAt),
      sql`${saleOrders.status} in ('CONFIRMED', 'PARTIALLY_FULFILLED')`,
      sql`${saleOrderItems.quantity} > ${saleOrderItems.dispatchedQuantity}`,
    ];
    if (q.dateFrom) c.push(gte(saleOrders.orderDate, q.dateFrom));
    if (q.dateTo) c.push(lte(saleOrders.orderDate, q.dateTo));
    if (q.customerId) c.push(eq(saleOrders.customerId, q.customerId));
    if (q.warehouseId) c.push(eq(saleOrders.warehouseId, q.warehouseId));
    if (q.salesTeamId) c.push(eq(saleOrders.salesTeamId, q.salesTeamId));

    const rows = await db
      .select({
        orderNumber: saleOrders.orderNumber,
        orderDate: saleOrders.orderDate,
        customerName: customers.customerName,
        productName: products.productName,
        uom: sql<string>`(select u.code from uoms u where u.id = coalesce(${products.salesUomId}, ${products.uomId}))`,
        quantity: saleOrderItems.quantity,
        dispatchedQuantity: saleOrderItems.dispatchedQuantity,
        pendingQuantity: sql<string>`${saleOrderItems.quantity} - ${saleOrderItems.dispatchedQuantity}`,
        expectedDeliveryDate: saleOrders.expectedDeliveryDate,
        daysOverdue: sql<string>`case when ${saleOrders.expectedDeliveryDate} is null then 0
          else greatest(0, (current_date - ${saleOrders.expectedDeliveryDate})::int) end`,
      })
      .from(saleOrderItems)
      .innerJoin(saleOrders, eq(saleOrders.id, saleOrderItems.saleOrderId))
      .innerJoin(customers, eq(customers.id, saleOrders.customerId))
      .innerJoin(products, eq(products.id, saleOrderItems.productId))
      .where(and(...c))
      .orderBy(desc(saleOrders.expectedDeliveryDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['quantity', 'dispatchedQuantity', 'pendingQuantity']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 11. Quotation conversion                                            */
/* ------------------------------------------------------------------ */

const quotationConversion: ReportSpec = {
  id: 'quotation-conversion',
  name: 'Quotation Conversion',
  group: 'SALES',
  description: 'How quotations resolved, by customer — quoted value against what converted.',
  permission: PERMISSIONS.QUOTATION_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId'],
  columns: [
    { key: 'customerName', label: 'Customer' },
    { key: 'quotationCount', label: 'Quotations', type: 'number', total: true },
    { key: 'convertedCount', label: 'Converted', type: 'number', total: true },
    { key: 'rejectedCount', label: 'Rejected', type: 'number', total: true },
    { key: 'quotedValue', label: 'Quoted Value', type: 'money', total: true },
    { key: 'convertedValue', label: 'Converted Value', type: 'money', total: true },
    { key: 'conversionRate', label: 'Conversion %', type: 'number' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(quotations.tenantId, tenantId), isNull(quotations.deletedAt)];
    if (q.dateFrom) c.push(gte(quotations.quotationDate, q.dateFrom));
    if (q.dateTo) c.push(lte(quotations.quotationDate, q.dateTo));
    if (q.customerId) c.push(eq(quotations.customerId, q.customerId));

    const rows = await db
      .select({
        customerName: customers.customerName,
        quotationCount: sql<string>`count(*)`,
        convertedCount: sql<string>`count(*) filter (where ${quotations.status} = 'CONVERTED')`,
        rejectedCount: sql<string>`count(*) filter (where ${quotations.status} = 'REJECTED')`,
        quotedValue: sql<string>`coalesce(sum(${quotations.grandTotal}), 0)`,
        convertedValue: sql<string>`coalesce(sum(${quotations.grandTotal}) filter (where ${quotations.status} = 'CONVERTED'), 0)`,
        // Of everything quoted, how much became an order — 0 when nothing was quoted.
        conversionRate: sql<string>`case when count(*) = 0 then 0
          else round(count(*) filter (where ${quotations.status} = 'CONVERTED')::numeric * 100 / count(*), 1) end`,
      })
      .from(quotations)
      .innerJoin(customers, eq(customers.id, quotations.customerId))
      .where(and(...c))
      .groupBy(customers.id, customers.customerName)
      .orderBy(desc(sql`coalesce(sum(${quotations.grandTotal}), 0)`));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['quotationCount', 'convertedCount', 'rejectedCount', 'quotedValue', 'convertedValue']),
      total: rows.length,
    };
  },
};

/* ------------------------------------------------------------------ */
/* 12. Cancelled sale orders                                           */
/* ------------------------------------------------------------------ */

const cancelledOrders: ReportSpec = {
  id: 'cancelled-sale-orders',
  name: 'Cancelled Sale Orders',
  group: 'SALES',
  description: 'Orders cancelled after being raised, with the stated reason.',
  permission: PERMISSIONS.SO_VIEW,
  filters: ['dateFrom', 'dateTo', 'customerId', 'salesTeamId', 'search'],
  columns: [
    { key: 'orderNumber', label: 'Order No' },
    { key: 'orderDate', label: 'Order Date', type: 'date' },
    { key: 'customerName', label: 'Customer' },
    { key: 'grandTotal', label: 'Lost Value', type: 'money', total: true },
    { key: 'cancelledAt', label: 'Cancelled On', type: 'date' },
    { key: 'cancelReason', label: 'Reason' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [
      eq(saleOrders.tenantId, tenantId),
      isNull(saleOrders.deletedAt),
      eq(saleOrders.status, 'CANCELLED'),
    ];
    if (q.dateFrom) c.push(gte(saleOrders.orderDate, q.dateFrom));
    if (q.dateTo) c.push(lte(saleOrders.orderDate, q.dateTo));
    if (q.customerId) c.push(eq(saleOrders.customerId, q.customerId));
    if (q.salesTeamId) c.push(eq(saleOrders.salesTeamId, q.salesTeamId));
    if (q.search) c.push(ilike(saleOrders.orderNumber, `%${q.search}%`));

    const rows = await db
      .select({
        orderNumber: saleOrders.orderNumber,
        orderDate: saleOrders.orderDate,
        customerName: customers.customerName,
        grandTotal: saleOrders.grandTotal,
        cancelledAt: saleOrders.cancelledAt,
        cancelReason: saleOrders.cancelReason,
      })
      .from(saleOrders)
      .innerJoin(customers, eq(customers.id, saleOrders.customerId))
      .where(and(...c))
      .orderBy(desc(saleOrders.cancelledAt));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['grandTotal']),
      total: rows.length,
    };
  },
};

export const SALES_REPORT_SPECS: ReportSpec[] = [
  salesRegister,
  saleOrderRegister,
  quotationRegister,
  deliveryRegister,
  customerOutstanding,
  collectionReport,
  productWiseSales,
  customerWiseSales,
  salesTeamPerformance,
  pendingDeliveries,
  quotationConversion,
  cancelledOrders,
];
