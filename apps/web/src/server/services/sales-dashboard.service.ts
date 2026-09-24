import { and, count, desc, eq, gte, isNull, lte, sql, type SQL } from 'drizzle-orm';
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
  salesInvoices,
  salesTeams,
  warehouses,
} from '../db';
import { getCommercialPipeline } from './commercial-dashboard.service';

export interface DashboardRange {
  dateFrom?: string;
  dateTo?: string;
  warehouseId?: string;
  customerId?: string;
  /** Both are real columns on sale_orders, so these narrow every figure honestly. */
  divisionId?: string;
  salesTeamId?: string;
}

const num = (value: unknown): number => (value === null || value === undefined ? 0 : Number(value));
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Orders that were actually committed to — drafts and cancellations are not sales. */
function committedSoConditions(tenantId: string, range: DashboardRange) {
  const conditions = [
    eq(saleOrders.tenantId, tenantId),
    isNull(saleOrders.deletedAt),
    sql`${saleOrders.status} not in ('DRAFT', 'CANCELLED')`,
  ];
  if (range.dateFrom) conditions.push(gte(saleOrders.orderDate, range.dateFrom));
  if (range.dateTo) conditions.push(lte(saleOrders.orderDate, range.dateTo));
  if (range.warehouseId) conditions.push(eq(saleOrders.warehouseId, range.warehouseId));
  if (range.customerId) conditions.push(eq(saleOrders.customerId, range.customerId));
  if (range.divisionId) conditions.push(eq(saleOrders.divisionId, range.divisionId));
  if (range.salesTeamId) conditions.push(eq(saleOrders.salesTeamId, range.salesTeamId));
  return and(...conditions);
}

/**
 * Headline figures for the Sales Dashboard — mirrors
 * purchase-dashboard.service.ts's getPurchaseSummary shape exactly, with the
 * sales-side equivalents (customer outstanding via sales_invoices instead of
 * supplier outstanding via purchase_invoices).
 */
export async function getSalesSummary(tenantId: string, range: DashboardRange) {
  const committed = committedSoConditions(tenantId, range);
  const monthStart = new Date();
  monthStart.setDate(1);
  const monthStartStr = monthStart.toISOString().slice(0, 10);

  const soStatusCount = (status: 'PENDING_APPROVAL' | 'CONFIRMED' | 'CANCELLED') =>
    db
      .select({ value: count() })
      .from(saleOrders)
      .where(and(eq(saleOrders.tenantId, tenantId), isNull(saleOrders.deletedAt), eq(saleOrders.status, status)));

  const [
    [totalRow],
    [monthRow],
    [pendingApprovalRow],
    [confirmedRow],
    [awaitingDeliveryRow],
    [cancelledRow],
    [openQuotationRow],
    [customerRow],
    [orderCountRow],
    [outstandingRow],
  ] = await Promise.all([
    db.select({ value: sql<string>`coalesce(sum(${saleOrders.grandTotal}), 0)` }).from(saleOrders).where(committed),
    db
      .select({ value: sql<string>`coalesce(sum(${saleOrders.grandTotal}), 0)` })
      .from(saleOrders)
      .where(committedSoConditions(tenantId, { ...range, dateFrom: monthStartStr })),
    soStatusCount('PENDING_APPROVAL'),
    soStatusCount('CONFIRMED'),
    // Confirmed or partly fulfilled = goods still owed to the customer.
    db
      .select({ value: count() })
      .from(saleOrders)
      .where(
        and(
          eq(saleOrders.tenantId, tenantId),
          isNull(saleOrders.deletedAt),
          sql`${saleOrders.status} in ('CONFIRMED', 'PARTIALLY_FULFILLED')`,
        ),
      ),
    db
      .select({ value: count(), sum: sql<string>`coalesce(sum(${saleOrders.grandTotal}), 0)` })
      .from(saleOrders)
      .where(and(eq(saleOrders.tenantId, tenantId), isNull(saleOrders.deletedAt), eq(saleOrders.status, 'CANCELLED'))),
    db
      .select({ value: count() })
      .from(quotations)
      .where(and(eq(quotations.tenantId, tenantId), isNull(quotations.deletedAt), sql`${quotations.status} in ('DRAFT', 'SENT')`)),
    db
      .select({ value: count() })
      .from(customers)
      .where(and(eq(customers.tenantId, tenantId), isNull(customers.deletedAt), eq(customers.status, 'ACTIVE'))),
    db.select({ value: count() }).from(saleOrders).where(committed),
    // Unpaid balance across live invoices — the real accounts-receivable figure.
    db
      .select({
        value: sql<string>`coalesce(sum(${salesInvoices.invoiceTotal} - ${salesInvoices.paidAmount}), 0)`,
        overdue: sql<string>`coalesce(sum(case when ${salesInvoices.dueDate} is not null and ${salesInvoices.dueDate} < current_date then ${salesInvoices.invoiceTotal} - ${salesInvoices.paidAmount} else 0 end), 0)`,
        invoices: count(),
      })
      .from(salesInvoices)
      .where(
        and(
          eq(salesInvoices.tenantId, tenantId),
          isNull(salesInvoices.deletedAt),
          sql`${salesInvoices.status} not in ('DRAFT', 'CANCELLED')`,
          sql`${salesInvoices.invoiceTotal} - ${salesInvoices.paidAmount} > 0`,
        ),
      ),
  ]);

  return {
    totalOrderValue: num(totalRow?.value),
    currentMonthOrderValue: num(monthRow?.value),
    pendingApprovalOrders: pendingApprovalRow?.value ?? 0,
    confirmedOrders: confirmedRow?.value ?? 0,
    awaitingDeliveryOrders: awaitingDeliveryRow?.value ?? 0,
    cancelledOrders: cancelledRow?.value ?? 0,
    cancelledValue: num(cancelledRow?.sum),
    openQuotations: openQuotationRow?.value ?? 0,
    activeCustomers: customerRow?.value ?? 0,
    committedOrderCount: orderCountRow?.value ?? 0,
    customerOutstanding: num(outstandingRow?.value),
    customerOverdue: num(outstandingRow?.overdue),
    outstandingInvoiceCount: outstandingRow?.invoices ?? 0,
  };
}

/** Committed order value per calendar month. */
export async function getSalesTrend(tenantId: string, range: DashboardRange) {
  const rows = await db
    .select({
      month: sql<string>`to_char(${saleOrders.orderDate}, 'YYYY-MM')`,
      value: sql<string>`coalesce(sum(${saleOrders.grandTotal}), 0)`,
      orders: count(),
    })
    .from(saleOrders)
    .where(committedSoConditions(tenantId, range))
    .groupBy(sql`to_char(${saleOrders.orderDate}, 'YYYY-MM')`)
    .orderBy(sql`to_char(${saleOrders.orderDate}, 'YYYY-MM')`);

  return rows.map((r) => ({ month: r.month, value: num(r.value), orders: r.orders }));
}

export async function getSalesByCustomer(tenantId: string, range: DashboardRange, limit = 10) {
  const rows = await db
    .select({
      customerId: saleOrders.customerId,
      customerName: customers.customerName,
      value: sql<string>`coalesce(sum(${saleOrders.grandTotal}), 0)`,
      orders: count(),
    })
    .from(saleOrders)
    .innerJoin(customers, eq(customers.id, saleOrders.customerId))
    .where(committedSoConditions(tenantId, range))
    .groupBy(saleOrders.customerId, customers.customerName)
    .orderBy(desc(sql`sum(${saleOrders.grandTotal})`))
    .limit(limit);

  return rows.map((r) => ({ customerId: r.customerId, customerName: r.customerName, value: num(r.value), orders: r.orders }));
}

export async function getSalesByProduct(tenantId: string, range: DashboardRange, limit = 10) {
  const rows = await db
    .select({
      productId: saleOrderItems.productId,
      productName: products.productName,
      sku: products.sku,
      quantity: sql<string>`coalesce(sum(${saleOrderItems.quantity}), 0)`,
      value: sql<string>`coalesce(sum(${saleOrderItems.lineTotal}), 0)`,
    })
    .from(saleOrderItems)
    .innerJoin(saleOrders, eq(saleOrders.id, saleOrderItems.saleOrderId))
    .innerJoin(products, eq(products.id, saleOrderItems.productId))
    .where(committedSoConditions(tenantId, range))
    .groupBy(saleOrderItems.productId, products.productName, products.sku)
    .orderBy(desc(sql`sum(${saleOrderItems.lineTotal})`))
    .limit(limit);

  return rows.map((r) => ({ productId: r.productId, productName: r.productName, sku: r.sku, quantity: num(r.quantity), value: num(r.value) }));
}

/** A line's own warehouse overrides the header's — same fallback used by sale-order.service.ts's own stock logic. */
export async function getSalesByWarehouse(tenantId: string, range: DashboardRange) {
  const warehouseIdExpr = sql<string>`coalesce(${saleOrderItems.warehouseId}, ${saleOrders.warehouseId})`;
  const rows = await db
    .select({
      warehouseId: warehouseIdExpr,
      warehouseName: warehouses.name,
      value: sql<string>`coalesce(sum(${saleOrderItems.lineTotal}), 0)`,
      orders: sql<string>`count(distinct ${saleOrders.id})`,
    })
    .from(saleOrderItems)
    .innerJoin(saleOrders, eq(saleOrders.id, saleOrderItems.saleOrderId))
    .innerJoin(warehouses, eq(warehouses.id, warehouseIdExpr))
    .where(committedSoConditions(tenantId, range))
    .groupBy(warehouseIdExpr, warehouses.name)
    .orderBy(desc(sql`sum(${saleOrderItems.lineTotal})`));

  return rows.map((r) => ({ warehouseId: r.warehouseId, warehouseName: r.warehouseName, value: num(r.value), orders: num(r.orders) }));
}

export async function getSalesByDivision(tenantId: string, range: DashboardRange, limit = 10) {
  const rows = await db
    .select({
      divisionId: saleOrders.divisionId,
      divisionName: customerDivisions.divisionName,
      value: sql<string>`coalesce(sum(${saleOrders.grandTotal}), 0)`,
      orders: count(),
    })
    .from(saleOrders)
    .innerJoin(customerDivisions, eq(customerDivisions.id, saleOrders.divisionId))
    .where(committedSoConditions(tenantId, range))
    .groupBy(saleOrders.divisionId, customerDivisions.divisionName)
    .orderBy(desc(sql`sum(${saleOrders.grandTotal})`))
    .limit(limit);

  return rows.map((r) => ({ divisionId: r.divisionId, divisionName: r.divisionName, value: num(r.value), orders: r.orders }));
}

/** SO count by status — the pipeline view, all-time (ignores the range filter, matching Purchase's convention). */
export async function getSalesOrderStatusBreakdown(tenantId: string) {
  const rows = await db
    .select({ status: saleOrders.status, value: count() })
    .from(saleOrders)
    .where(and(eq(saleOrders.tenantId, tenantId), isNull(saleOrders.deletedAt)))
    .groupBy(saleOrders.status);

  return rows.map((r) => ({ status: r.status, count: r.value }));
}

/** Ordered vs reserved vs dispatched, across committed orders in range. */
export async function getFulfillmentSummary(tenantId: string, range: DashboardRange) {
  const [row] = await db
    .select({
      ordered: sql<string>`coalesce(sum(${saleOrderItems.quantity}), 0)`,
      reserved: sql<string>`coalesce(sum(${saleOrderItems.reservedQuantity}), 0)`,
      dispatched: sql<string>`coalesce(sum(${saleOrderItems.dispatchedQuantity}), 0)`,
    })
    .from(saleOrderItems)
    .innerJoin(saleOrders, eq(saleOrders.id, saleOrderItems.saleOrderId))
    .where(committedSoConditions(tenantId, range));

  const ordered = num(row?.ordered);
  const reserved = num(row?.reserved);
  const dispatched = num(row?.dispatched);
  return {
    ordered,
    reserved,
    dispatched,
    fulfillmentRate: ordered === 0 ? 0 : round2((dispatched / ordered) * 100),
  };
}

/** Due-window counts and on-time-vs-late delivery, derived from real dates — never fabricated. */
export async function getDeliveryPerformance(tenantId: string, limit = 10) {
  const openBase = and(
    eq(saleOrders.tenantId, tenantId),
    isNull(saleOrders.deletedAt),
    sql`${saleOrders.status} in ('CONFIRMED', 'PARTIALLY_FULFILLED')`,
    sql`${saleOrders.expectedDeliveryDate} is not null`,
  );

  const windowCount = (whenSql: SQL) =>
    db.select({ value: count() }).from(saleOrders).where(and(openBase, whenSql));

  const [[dueToday], [dueTomorrow], [dueThisWeek], [overdueRow], onTimeStats, overdueOrders] = await Promise.all([
    windowCount(sql`${saleOrders.expectedDeliveryDate} = current_date`),
    windowCount(sql`${saleOrders.expectedDeliveryDate} = current_date + interval '1 day'`),
    windowCount(sql`${saleOrders.expectedDeliveryDate} between current_date and current_date + interval '7 days'`),
    db.select({ value: count() }).from(saleOrders).where(and(openBase, sql`${saleOrders.expectedDeliveryDate} < current_date`)),
    db.execute<{ on_time: number; late: number; total: number }>(sql`
      select
        count(*) filter (where t.max_delivery_date <= t.expected_delivery_date)::int as on_time,
        count(*) filter (where t.max_delivery_date > t.expected_delivery_date)::int as late,
        count(*)::int as total
      from (
        select so.id, so.expected_delivery_date, max(d.delivery_date) as max_delivery_date
        from sale_orders so
        inner join deliveries d on d.sale_order_id = so.id and d.status = 'POSTED'
        where so.tenant_id = ${tenantId} and so.deleted_at is null
          and so.status = 'FULFILLED' and so.expected_delivery_date is not null
        group by so.id, so.expected_delivery_date
      ) t
    `),
    db.execute<{
      id: string;
      order_number: string;
      customer_name: string;
      expected_delivery_date: string;
      days_overdue: number;
      pending_quantity: string;
      grand_total: string;
    }>(sql`
      select so.id, so.order_number, c.customer_name, so.expected_delivery_date,
        (current_date - so.expected_delivery_date)::int as days_overdue,
        coalesce((select sum(soi.quantity - soi.dispatched_quantity) from sale_order_items soi where soi.sale_order_id = so.id), 0)::text as pending_quantity,
        so.grand_total
      from sale_orders so
      inner join customers c on c.id = so.customer_id
      where so.tenant_id = ${tenantId} and so.deleted_at is null
        and so.status in ('CONFIRMED', 'PARTIALLY_FULFILLED')
        and so.expected_delivery_date is not null and so.expected_delivery_date < current_date
      order by so.expected_delivery_date asc
      limit ${limit}
    `),
  ]);

  const stats = onTimeStats.rows[0];
  const onTime = Number(stats?.on_time ?? 0);
  const late = Number(stats?.late ?? 0);
  const total = Number(stats?.total ?? 0);

  return {
    dueToday: dueToday?.value ?? 0,
    dueTomorrow: dueTomorrow?.value ?? 0,
    dueThisWeek: dueThisWeek?.value ?? 0,
    overdue: overdueRow?.value ?? 0,
    onTimeDeliveryPercent: total === 0 ? null : round2((onTime / total) * 100),
    onTimeCount: onTime,
    lateCount: late,
    overdueOrders: overdueOrders.rows.map((r) => ({
      id: r.id,
      orderNumber: r.order_number,
      customerName: r.customer_name,
      expectedDeliveryDate: r.expected_delivery_date,
      daysOverdue: Number(r.days_overdue),
      pendingQuantity: num(r.pending_quantity),
      grandTotal: num(r.grand_total),
    })),
  };
}

/** Approval-cycle stats — first instance of this calc anywhere in the codebase: joins the status trail's PENDING_APPROVAL entry to the approval decision that followed it. */
export async function getApprovalSummary(tenantId: string, limit = 10) {
  const [[pendingRow], avgTimeRows, [rejectedRow], pendingLongest] = await Promise.all([
    db
      .select({ value: count(), sum: sql<string>`coalesce(sum(${saleOrders.grandTotal}), 0)` })
      .from(saleOrders)
      .where(and(eq(saleOrders.tenantId, tenantId), isNull(saleOrders.deletedAt), eq(saleOrders.status, 'PENDING_APPROVAL'))),
    db.execute<{ avg_hours: number }>(sql`
      select avg(extract(epoch from (a.decided_at - h.changed_at)) / 3600)::float as avg_hours
      from sale_order_approvals a
      inner join sale_order_status_history h
        on h.sale_order_id = a.sale_order_id and h.to_status = 'PENDING_APPROVAL'
      where a.tenant_id = ${tenantId}
    `),
    db
      .select({ value: count() })
      .from(saleOrderApprovals)
      .where(and(eq(saleOrderApprovals.tenantId, tenantId), eq(saleOrderApprovals.decision, 'REJECTED'))),
    db.execute<{ id: string; order_number: string; customer_name: string; grand_total: string; pending_since: Date; hours_pending: number }>(sql`
      select so.id, so.order_number, c.customer_name, so.grand_total, h.changed_at as pending_since,
        extract(epoch from (now() - h.changed_at)) / 3600 as hours_pending
      from sale_orders so
      inner join customers c on c.id = so.customer_id
      inner join lateral (
        select changed_at from sale_order_status_history
        where sale_order_id = so.id and to_status = 'PENDING_APPROVAL'
        order by changed_at desc limit 1
      ) h on true
      where so.tenant_id = ${tenantId} and so.deleted_at is null and so.status = 'PENDING_APPROVAL'
      order by h.changed_at asc
      limit ${limit}
    `),
  ]);

  return {
    pendingCount: pendingRow?.value ?? 0,
    pendingValue: num(pendingRow?.sum),
    averageApprovalHours: avgTimeRows.rows[0]?.avg_hours != null ? round2(Number(avgTimeRows.rows[0].avg_hours)) : null,
    rejectedCount: rejectedRow?.value ?? 0,
    pendingLongest: pendingLongest.rows.map((r) => ({
      id: r.id,
      orderNumber: r.order_number,
      customerName: r.customer_name,
      grandTotal: num(r.grand_total),
      pendingSince: r.pending_since,
      hoursPending: round2(Number(r.hours_pending)),
    })),
  };
}

/** Mirrors md-dashboard.service.ts's getPayables() bucket() pattern exactly, applied to sales_invoices/customers. */
export async function getPaymentAging(tenantId: string, limit = 10) {
  const outstanding = sql`${salesInvoices.invoiceTotal} - ${salesInvoices.paidAmount}`;
  const baseWhere = and(
    eq(salesInvoices.tenantId, tenantId),
    isNull(salesInvoices.deletedAt),
    sql`${salesInvoices.status} not in ('DRAFT', 'CANCELLED')`,
    sql`${outstanding} > 0`,
  );

  const bucket = (whenSql: SQL) =>
    db.select({ value: sql<string>`coalesce(sum(${outstanding}), 0)` }).from(salesInvoices).where(and(baseWhere, whenSql));

  const [[totalRow], [current], [b1], [b2], [b3], [b4], customerRows] = await Promise.all([
    db.select({ value: sql<string>`coalesce(sum(${outstanding}), 0)`, n: count() }).from(salesInvoices).where(baseWhere),
    bucket(sql`${salesInvoices.dueDate} is null or ${salesInvoices.dueDate} >= current_date`),
    bucket(sql`${salesInvoices.dueDate} < current_date and ${salesInvoices.dueDate} >= current_date - interval '30 days'`),
    bucket(sql`${salesInvoices.dueDate} < current_date - interval '30 days' and ${salesInvoices.dueDate} >= current_date - interval '60 days'`),
    bucket(sql`${salesInvoices.dueDate} < current_date - interval '60 days' and ${salesInvoices.dueDate} >= current_date - interval '90 days'`),
    bucket(sql`${salesInvoices.dueDate} < current_date - interval '90 days'`),
    db
      .select({
        customerId: customers.id,
        customerName: customers.customerName,
        outstanding: sql<string>`coalesce(sum(${outstanding}), 0)`,
        overdue: sql<string>`coalesce(sum(case when ${salesInvoices.dueDate} < current_date then ${outstanding} else 0 end), 0)`,
        invoiceCount: count(),
      })
      .from(salesInvoices)
      .innerJoin(customers, eq(customers.id, salesInvoices.customerId))
      .where(baseWhere)
      .groupBy(customers.id, customers.customerName)
      .orderBy(desc(sql`coalesce(sum(${outstanding}), 0)`))
      .limit(limit),
  ]);

  const total = num(totalRow?.value);
  const overdue = num(b1?.value) + num(b2?.value) + num(b3?.value) + num(b4?.value);
  const totalInvoicedRow = await db
    .select({ value: sql<string>`coalesce(sum(${salesInvoices.invoiceTotal}), 0)`, paid: sql<string>`coalesce(sum(${salesInvoices.paidAmount}), 0)` })
    .from(salesInvoices)
    .where(and(eq(salesInvoices.tenantId, tenantId), isNull(salesInvoices.deletedAt), sql`${salesInvoices.status} not in ('DRAFT', 'CANCELLED')`));
  const totalInvoiced = num(totalInvoicedRow[0]?.value);
  const totalPaid = num(totalInvoicedRow[0]?.paid);

  return {
    totalOutstanding: total,
    invoiceCount: totalRow?.n ?? 0,
    overdue,
    collectionPercent: totalInvoiced === 0 ? 100 : round2((totalPaid / totalInvoiced) * 100),
    aging: {
      current: num(current?.value),
      d0to30: num(b1?.value),
      d31to60: num(b2?.value),
      d61to90: num(b3?.value),
      d90plus: num(b4?.value),
    },
    topCustomers: customerRows.map((r) => ({
      customerId: r.customerId,
      customerName: r.customerName,
      outstanding: num(r.outstanding),
      overdue: num(r.overdue),
      invoiceCount: r.invoiceCount,
    })),
  };
}

/**
 * Team-level performance — deliberately not "salesperson" performance.
 * sale_orders has no individual-salesperson column, only salesTeamId (a
 * team/group FK); attributing to one person here would be inventing data
 * the schema doesn't support.
 */
export async function getSalesTeamPerformance(tenantId: string, range: DashboardRange) {
  const rows = await db
    .select({
      teamId: saleOrders.salesTeamId,
      teamName: salesTeams.name,
      orders: count(),
      value: sql<string>`coalesce(sum(${saleOrders.grandTotal}), 0)`,
    })
    .from(saleOrders)
    .innerJoin(salesTeams, eq(salesTeams.id, saleOrders.salesTeamId))
    .where(committedSoConditions(tenantId, range))
    .groupBy(saleOrders.salesTeamId, salesTeams.name)
    .orderBy(desc(sql`sum(${saleOrders.grandTotal})`));

  return rows.map((r) => ({ teamId: r.teamId, teamName: r.teamName, orders: r.orders, value: num(r.value) }));
}

export async function getRecentOrders(tenantId: string, limit = 5) {
  return db
    .select({
      id: saleOrders.id,
      orderNumber: saleOrders.orderNumber,
      orderDate: saleOrders.orderDate,
      customerName: customers.customerName,
      grandTotal: saleOrders.grandTotal,
      status: saleOrders.status,
    })
    .from(saleOrders)
    .innerJoin(customers, eq(customers.id, saleOrders.customerId))
    .where(and(eq(saleOrders.tenantId, tenantId), isNull(saleOrders.deletedAt)))
    .orderBy(desc(saleOrders.createdAt))
    .limit(limit);
}

export interface SalesInsight {
  tone: 'positive' | 'warning';
  message: string;
}

/** Mirrors lead-dashboard.service.ts's buildInsights() exactly — narrates already-fetched aggregates, zero extra queries. */
function buildInsights(parts: {
  summary: Awaited<ReturnType<typeof getSalesSummary>>;
  trend: Awaited<ReturnType<typeof getSalesTrend>>;
  byCustomer: Awaited<ReturnType<typeof getSalesByCustomer>>;
  byWarehouse: Awaited<ReturnType<typeof getSalesByWarehouse>>;
  deliveryPerformance: Awaited<ReturnType<typeof getDeliveryPerformance>>;
  approvalSummary: Awaited<ReturnType<typeof getApprovalSummary>>;
}): SalesInsight[] {
  const insights: SalesInsight[] = [];

  const trend = parts.trend;
  if (trend.length >= 2) {
    const last = trend[trend.length - 1]!;
    const prev = trend[trend.length - 2]!;
    if (prev.value > 0) {
      const growth = round2(((last.value - prev.value) / prev.value) * 100);
      if (growth !== 0) {
        insights.push({
          tone: growth > 0 ? 'positive' : 'warning',
          message: `Order value ${growth > 0 ? 'grew' : 'declined'} ${Math.abs(growth)}% versus the previous month.`,
        });
      }
    }
  }

  if (parts.deliveryPerformance.overdue > 0) {
    insights.push({
      tone: 'warning',
      message: `${parts.deliveryPerformance.overdue} order${parts.deliveryPerformance.overdue === 1 ? ' is' : 's are'} overdue for delivery.`,
    });
  }

  const totalCustomerValue = parts.byCustomer.reduce((s, r) => s + r.value, 0);
  const topCustomer = parts.byCustomer[0];
  if (topCustomer && totalCustomerValue > 0) {
    const share = Math.round((topCustomer.value / totalCustomerValue) * 100);
    if (share >= 20) {
      insights.push({ tone: 'positive', message: `${topCustomer.customerName} accounts for ${share}% of order value in this period.` });
    }
  }

  const busiestWarehouse = [...parts.byWarehouse].sort((a, b) => b.orders - a.orders)[0];
  if (busiestWarehouse) {
    insights.push({ tone: 'positive', message: `${busiestWarehouse.warehouseName} is fulfilling the most orders this period.` });
  }

  const longPending = parts.approvalSummary.pendingLongest.filter((p) => p.hoursPending > 48).length;
  if (longPending > 0) {
    insights.push({
      tone: 'warning',
      message: `${longPending} sale order${longPending === 1 ? ' has' : 's have'} been pending approval for over 2 days.`,
    });
  }

  return insights;
}

/** The full composer — one round trip, mirrors purchase-dashboard.service.ts's aggregation shape. */
export async function getSalesDashboard(tenantId: string, range: DashboardRange) {
  const [summary, trend, byCustomer, byProduct, byWarehouse, byDivision, statusBreakdown, fulfillment, deliveryPerformance, approvalSummary, paymentAging, teamPerformance, recentOrders] =
    await Promise.all([
      getSalesSummary(tenantId, range),
      getSalesTrend(tenantId, range),
      getSalesByCustomer(tenantId, range),
      getSalesByProduct(tenantId, range),
      getSalesByWarehouse(tenantId, range),
      getSalesByDivision(tenantId, range),
      getSalesOrderStatusBreakdown(tenantId),
      getFulfillmentSummary(tenantId, range),
      getDeliveryPerformance(tenantId),
      getApprovalSummary(tenantId),
      getPaymentAging(tenantId),
      getSalesTeamPerformance(tenantId, range),
      getRecentOrders(tenantId),
    ]);

  // Proposal → Quotation → Negotiation → Accepted → Order (spec §27). Fetched
  // after the block above rather than inside it to keep that Promise.all's
  // destructuring readable; it is one more round trip on an already-parallel
  // page load.
  const commercialPipeline = await getCommercialPipeline(tenantId, {
    dateFrom: range.dateFrom,
    dateTo: range.dateTo,
    customerId: range.customerId,
  });

  const insights = buildInsights({ summary, trend, byCustomer, byWarehouse, deliveryPerformance, approvalSummary });

  return {
    summary,
    trend,
    byCustomer,
    byProduct,
    byWarehouse,
    byDivision,
    statusBreakdown,
    fulfillment,
    deliveryPerformance,
    approvalSummary,
    paymentAging,
    teamPerformance,
    recentOrders,
    commercialPipeline,
    insights,
  };
}
