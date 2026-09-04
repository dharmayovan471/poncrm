import { and, count, desc, eq, gte, isNull, lte, sql, type SQL } from 'drizzle-orm';
import {
  campaigns,
  customers,
  db,
  opportunities,
  products,
  purchaseInvoices,
  purchaseOrders,
  stockBalances,
  suppliers,
  users,
  warehouses,
} from '../db';
import { getCrmDashboard } from './crm-dashboard.service';
import { getMarketingDashboard } from './marketing-dashboard.service';
import { getPurchaseSummary, getPurchaseTrend, getPurchaseBySupplier, type DashboardRange } from './purchase-dashboard.service';
import { getStockSummary, getStockValueByWarehouse, getStockValueByCategory, getLowStockItems } from './inventory-dashboard.service';

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const round2 = (v: number) => Math.round(v * 100) / 100;
const money = (v: number) => round2(v).toFixed(2);

/**
 * The end of the given calendar date, inclusive.
 *
 * `new Date('2026-08-28')` parses to *midnight* — 2026-08-28T00:00:00.000Z —
 * so a naive `lte(timestampColumn, new Date(dateTo))` silently excludes
 * everything that happened after midnight on the very day it was supposed to
 * include. Against a `timestamp` column (`opportunities.wonAt`,
 * `.createdAt`) that means "today" as an end date drops essentially all of
 * today's activity from every "up to now" filter — the one day someone is
 * most likely to be looking. `date`-typed columns (`purchase_orders.po_date`)
 * have no time component and are compared as bare strings elsewhere in this
 * file, so they are not affected and do not go through this helper.
 */
function endOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  d.setHours(23, 59, 59, 999);
  return d;
}

export interface MdDashboardFilters {
  dateFrom?: string;
  dateTo?: string;
  warehouseId?: string;
  salesTeamId?: string;
  assignedTo?: string;
}

/**
 * Which module panels this caller may see.
 *
 * `MD_DASHBOARD_VIEW` gets you the shell — the KPI rollup, alerts and the
 * layout itself. Each panel inside it still asks for the same permission its
 * own module screen would: a viewer without `STOCK_VIEW` gets an Inventory
 * panel that says so, not inventory numbers smuggled in through a different
 * door. This is the one place in the app where "view everything" and "view
 * nothing you're not otherwise entitled to" have to both be true at once.
 */
export interface MdVisibility {
  crm: boolean;
  marketing: boolean;
  purchase: boolean;
  inventory: boolean;
}

/** The previous window of equal length, immediately before this one — for growth %. */
function priorPeriod(dateFrom?: string, dateTo?: string): { from?: string; to?: string } {
  if (!dateFrom || !dateTo) return {};
  const from = new Date(dateFrom);
  const to = new Date(dateTo);
  const spanMs = to.getTime() - from.getTime();
  const priorTo = new Date(from.getTime() - 86_400_000);
  const priorFrom = new Date(priorTo.getTime() - spanMs);
  return { from: priorFrom.toISOString().slice(0, 10), to: priorTo.toISOString().slice(0, 10) };
}

function growthPercent(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null; // undefined growth off a zero base, not "infinite"
  return round2(((current - previous) / previous) * 100);
}

/* ------------------------------------------------------------------ */
/* Revenue — realised value of won deals. There is no separate sales    */
/* order/invoice module in this system, so a closed opportunity's       */
/* `closedValue` is the only figure that represents money actually won. */
/* ------------------------------------------------------------------ */

async function wonRevenue(tenantId: string, f: MdDashboardFilters, dateFrom?: string, dateTo?: string) {
  const conditions: SQL[] = [
    eq(opportunities.tenantId, tenantId),
    isNull(opportunities.deletedAt),
    sql`exists (select 1 from lead_stages s where s.id = ${opportunities.stageId} and s.behaviour = 'CONVERTED')`,
  ];
  if (dateFrom) conditions.push(gte(opportunities.wonAt, new Date(dateFrom)));
  if (dateTo) conditions.push(lte(opportunities.wonAt, endOfDay(dateTo)));
  if (f.salesTeamId) conditions.push(eq(opportunities.salesTeamId, f.salesTeamId));
  if (f.assignedTo) conditions.push(eq(opportunities.assignedTo, f.assignedTo));

  const [row] = await db
    .select({ value: sql<string>`coalesce(sum(${opportunities.closedValue}), 0)`, n: count() })
    .from(opportunities)
    .where(and(...conditions));
  return { value: round2(num(row?.value)), count: row?.n ?? 0 };
}

/* ------------------------------------------------------------------ */
/* Executive KPIs                                                      */
/* ------------------------------------------------------------------ */

export async function getExecutiveKpis(tenantId: string, f: MdDashboardFilters, visibility: MdVisibility) {
  const prior = priorPeriod(f.dateFrom, f.dateTo);
  const purchaseRange: DashboardRange = { dateFrom: f.dateFrom, dateTo: f.dateTo, warehouseId: f.warehouseId };

  const [current, previous, purchase, stock] = await Promise.all([
    wonRevenue(tenantId, f, f.dateFrom, f.dateTo),
    wonRevenue(tenantId, f, prior.from, prior.to),
    visibility.purchase ? getPurchaseSummary(tenantId, purchaseRange) : null,
    visibility.inventory ? getStockSummary(tenantId, f.warehouseId) : null,
  ]);

  return {
    revenue: {
      total: money(current.value),
      previousPeriod: money(previous.value),
      growthPercent: growthPercent(current.value, previous.value),
      dealsWon: current.count,
    },
    /**
     * A revenue-minus-purchase-spend approximation, not a formal
     * COGS-matched gross profit. This system has no sales-order module that
     * links a won deal to the specific units and their purchase cost, so a
     * true "cost of goods actually sold" figure cannot be computed from real
     * data yet. Purchase spend in the same window is the closest real proxy
     * available, and the UI labels it as an approximation rather than
     * presenting it as an audited figure.
     */
    grossProfitApprox: purchase
      ? {
          revenue: money(current.value),
          purchaseSpend: money(purchase.totalPurchase),
          approxGrossProfit: money(current.value - purchase.totalPurchase),
          approxMarginPercent: current.value === 0 ? null : round2(((current.value - purchase.totalPurchase) / current.value) * 100),
        }
      : null,
    purchase: purchase
      ? {
          total: money(purchase.totalPurchase),
          currentMonth: money(purchase.currentMonthPurchase),
          pendingApprovalOrders: purchase.pendingApprovalOrders,
          supplierOutstanding: money(purchase.supplierOutstanding),
        }
      : null,
    inventory: stock
      ? {
          stockValue: money(stock.totalStockValue),
          lowStockCount: stock.lowStockCount,
          outOfStockCount: stock.outOfStockCount,
        }
      : null,
  };
}

/* ------------------------------------------------------------------ */
/* Revenue trend — current FY vs previous FY, monthly.                 */
/* ------------------------------------------------------------------ */

export async function getRevenueTrend(tenantId: string, f: MdDashboardFilters) {
  const now = new Date();
  const fyStartMonth = 3; // April — matches the Indian financial year used elsewhere in this codebase's document numbering.
  const fyStartYear = now.getMonth() >= fyStartMonth ? now.getFullYear() : now.getFullYear() - 1;

  const monthsOf = (yearStart: number) => {
    const list: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      const d = new Date(yearStart, fyStartMonth + i, 1);
      list.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    return list;
  };

  async function seriesFor(yearStart: number) {
    const from = new Date(yearStart, fyStartMonth, 1).toISOString().slice(0, 10);
    const to = new Date(yearStart + 1, fyStartMonth, 0).toISOString().slice(0, 10);

    const [revenueRows, purchase] = await Promise.all([
      db
        .select({
          month: sql<string>`to_char(${opportunities.wonAt}, 'YYYY-MM')`,
          value: sql<string>`coalesce(sum(${opportunities.closedValue}), 0)`,
        })
        .from(opportunities)
        .where(
          and(
            eq(opportunities.tenantId, tenantId),
            isNull(opportunities.deletedAt),
            sql`exists (select 1 from lead_stages s where s.id = ${opportunities.stageId} and s.behaviour = 'CONVERTED')`,
            gte(opportunities.wonAt, new Date(from)),
            lte(opportunities.wonAt, endOfDay(to)),
          ),
        )
        .groupBy(sql`to_char(${opportunities.wonAt}, 'YYYY-MM')`),
      getPurchaseTrend(tenantId, { dateFrom: from, dateTo: to, warehouseId: f.warehouseId }),
    ]);

    const revenueByMonth = new Map(revenueRows.map((r) => [r.month, num(r.value)]));
    const purchaseByMonth = new Map((purchase as Array<{ month: string; value: number }>).map((p) => [p.month, p.value]));

    return monthsOf(yearStart).map((month) => {
      const revenue = round2(revenueByMonth.get(month) ?? 0);
      const spend = round2(purchaseByMonth.get(month) ?? 0);
      return { month, revenue, purchase: spend, grossProfitApprox: round2(revenue - spend) };
    });
  }

  const [currentFy, previousFy] = await Promise.all([seriesFor(fyStartYear), seriesFor(fyStartYear - 1)]);

  const revenues = currentFy.map((m) => m.revenue);
  const nonZero = revenues.filter((v) => v > 0);
  // currentFy always has exactly 12 entries (monthsOf() is unconditional), so
  // the fallback is only to satisfy the type checker, never reached in practice.
  const first = currentFy[0] ?? { month: '', revenue: 0, purchase: 0, grossProfitApprox: 0 };
  const highest = currentFy.reduce((a, b) => (b.revenue > a.revenue ? b : a), first);
  const lowest = currentFy.reduce((a, b) => (b.revenue < a.revenue ? b : a), first);

  return {
    currentFy,
    previousFy,
    fyLabel: `FY ${fyStartYear}-${String((fyStartYear + 1) % 100).padStart(2, '0')}`,
    highestMonth: highest ? { month: highest.month, revenue: money(highest.revenue) } : null,
    lowestMonth: lowest ? { month: lowest.month, revenue: money(lowest.revenue) } : null,
    averageMonthlyRevenue: money(nonZero.length ? nonZero.reduce((s, v) => s + v, 0) / nonZero.length : 0),
  };
}

/* ------------------------------------------------------------------ */
/* Sales performance — pipeline funnel and a salesperson leaderboard.   */
/* ------------------------------------------------------------------ */

export async function getSalesPerformance(tenantId: string, f: MdDashboardFilters) {
  const oppConditions: SQL[] = [eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt)];
  if (f.dateFrom) oppConditions.push(gte(opportunities.createdAt, new Date(f.dateFrom)));
  if (f.dateTo) oppConditions.push(lte(opportunities.createdAt, endOfDay(f.dateTo)));
  if (f.salesTeamId) oppConditions.push(eq(opportunities.salesTeamId, f.salesTeamId));
  if (f.assignedTo) oppConditions.push(eq(opportunities.assignedTo, f.assignedTo));

  const rows = await db
    .select({
      owner: sql<string>`coalesce(${users.firstName} || ' ' || ${users.lastName}, 'Unassigned')`,
      stageName: sql<string>`s.name`,
      stageBehaviour: sql<string>`s.behaviour`,
      stageOrder: sql<number>`s.sort_order`,
      n: count(),
      expectedValue: sql<string>`coalesce(sum(${opportunities.expectedValue}), 0)`,
      closedValue: sql<string>`coalesce(sum(${opportunities.closedValue}), 0)`,
    })
    .from(opportunities)
    .leftJoin(users, eq(users.id, opportunities.assignedTo))
    .innerJoin(sql`lead_stages s`, sql`s.id = ${opportunities.stageId}`)
    .where(and(...oppConditions))
    .groupBy(sql`coalesce(${users.firstName} || ' ' || ${users.lastName}, 'Unassigned')`, sql`s.name`, sql`s.behaviour`, sql`s.sort_order`);

  // Funnel: every stage a deal has ever passed through, ordered by the
  // pipeline's own sort order — not hardcoded stage names, since a tenant may
  // rename or reorder stages freely.
  const byStage = new Map<string, { order: number; count: number }>();
  for (const r of rows) {
    const acc = byStage.get(r.stageName) ?? { order: r.stageOrder, count: 0 };
    acc.count += r.n;
    byStage.set(r.stageName, acc);
  }
  const funnel = [...byStage.entries()].map(([stage, v]) => ({ stage, count: v.count })).sort((a, b) => {
    const oa = byStage.get(a.stage)?.order ?? 0;
    const ob = byStage.get(b.stage)?.order ?? 0;
    return oa - ob;
  });

  // Leaderboard: one row per salesperson, folded from the per-(owner,stage) rows.
  const byOwner = new Map<string, { pipeline: number; won: number; wonValue: number; lost: number; total: number }>();
  for (const r of rows) {
    const acc = byOwner.get(r.owner) ?? { pipeline: 0, won: 0, wonValue: 0, lost: 0, total: 0 };
    acc.total += r.n;
    if (r.stageBehaviour === 'CONVERTED') {
      acc.won += r.n;
      acc.wonValue += num(r.closedValue);
    } else if (r.stageBehaviour === 'LOST') {
      acc.lost += r.n;
    } else {
      acc.pipeline += num(r.expectedValue);
    }
    byOwner.set(r.owner, acc);
  }
  const leaderboard = [...byOwner.entries()]
    .map(([owner, v]) => ({
      owner,
      pipelineValue: money(v.pipeline),
      won: v.won,
      wonValue: money(v.wonValue),
      lost: v.lost,
      // Target/Achievement are deliberately absent — there is no budget or
      // quota table in this system yet, so a percentage against a target
      // would have to be invented rather than read.
      winRate: v.won + v.lost === 0 ? 0 : round2((v.won / (v.won + v.lost)) * 100),
    }))
    .sort((a, b) => Number(b.wonValue) - Number(a.wonValue));

  const totals = [...byOwner.values()].reduce(
    (acc, v) => ({ pipeline: acc.pipeline + v.pipeline, won: acc.won + v.won, lost: acc.lost + v.lost, wonValue: acc.wonValue + v.wonValue }),
    { pipeline: 0, won: 0, lost: 0, wonValue: 0 },
  );

  return {
    funnel,
    leaderboard,
    kpis: {
      pipelineValue: money(totals.pipeline),
      wonDeals: totals.won,
      lostDeals: totals.lost,
      wonValue: money(totals.wonValue),
      averageOrderValue: totals.won === 0 ? null : money(totals.wonValue / totals.won),
      conversionRate: totals.won + totals.lost === 0 ? 0 : round2((totals.won / (totals.won + totals.lost)) * 100),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Warehouse comparison                                                */
/* ------------------------------------------------------------------ */

export async function getWarehouseComparison(tenantId: string) {
  // The correlated subqueries below reference `warehouses.id` as literal SQL
  // text, not as an interpolated column. This query has no join, and Drizzle
  // only qualifies a column with its table name when the query has one — on
  // a bare single-table select it renders `${warehouses.id}` as unqualified
  // `"id"`, which inside the subquery resolves to the *subquery's own* id
  // column instead of the outer warehouse's, and the correlation silently
  // breaks (see the identical bug fixed in marketing-reports.ts). `warehouses`
  // is the table's real, unaliased name here, so the literal text resolves
  // correctly regardless.
  const rows = await db
    .select({
      id: warehouses.id,
      name: warehouses.name,
      code: warehouses.code,
      capacity: warehouses.capacity,
      stockValue: sql<string>`coalesce((select sum(sb.stock_value) from stock_balances sb where sb.warehouse_id = warehouses.id), 0)`,
      quantity: sql<string>`coalesce((select sum(sb.quantity) from stock_balances sb where sb.warehouse_id = warehouses.id), 0)`,
      lowStockCount: sql<number>`(
        select count(*)::int from stock_balances sb
        join products p on p.id = sb.product_id
        where sb.warehouse_id = warehouses.id and sb.quantity > 0 and sb.quantity <= p.reorder_level
      )`,
    })
    .from(warehouses)
    .where(and(eq(warehouses.tenantId, tenantId), isNull(warehouses.deletedAt), eq(warehouses.isActive, true)))
    .orderBy(desc(sql`coalesce((select sum(sb.stock_value) from stock_balances sb where sb.warehouse_id = warehouses.id), 0)`));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    code: r.code,
    stockValue: money(num(r.stockValue)),
    quantity: num(r.quantity),
    lowStockCount: r.lowStockCount,
    // Null, not 0%, when no capacity was ever set — an empty warehouse and an
    // untracked one should not look identical.
    utilizationPercent: r.capacity && num(r.capacity) > 0 ? round2((num(r.quantity) / num(r.capacity)) * 100) : null,
  }));
}

/* ------------------------------------------------------------------ */
/* Dead stock — a balance with zero ledger movement in the window.      */
/* Genuinely computable from real data, unlike "expiring stock", which  */
/* would need an expiry date carried onto the balance row and does not  */
/* exist yet (captured at GRN, not yet propagated — see the inventory   */
/* dashboard service's own note on the same gap).                       */
/* ------------------------------------------------------------------ */

export async function getDeadStock(tenantId: string, sinceDays = 90, limit = 10) {
  const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString().slice(0, 10);

  const rows = await db
    .select({
      productId: stockBalances.productId,
      productName: products.productName,
      sku: products.sku,
      warehouseName: warehouses.name,
      quantity: stockBalances.quantity,
      stockValue: stockBalances.stockValue,
    })
    .from(stockBalances)
    .innerJoin(products, eq(products.id, stockBalances.productId))
    .innerJoin(warehouses, eq(warehouses.id, stockBalances.warehouseId))
    .where(
      and(
        eq(stockBalances.tenantId, tenantId),
        sql`${stockBalances.quantity} > 0`,
        sql`not exists (
          select 1 from stock_ledger sl
          where sl.product_id = ${stockBalances.productId}
            and sl.warehouse_id = ${stockBalances.warehouseId}
            and sl.txn_date >= ${since}
        )`,
      ),
    )
    .orderBy(desc(stockBalances.stockValue))
    .limit(limit);

  // Same unjoined-query pitfall as getWarehouseComparison above: this select
  // has no join, so `${stockBalances.productId}` would render as bare
  // `"product_id"` and the subquery's `sl.product_id = "product_id"` would
  // resolve against stock_ledger's own product_id column — comparing the
  // ledger to itself instead of correlating to the outer balance row, which
  // silently turns "no movement for this product" into "no movement for
  // anything, anywhere". `stock_balances` is the real table name, so the
  // literal text resolves correctly.
  const totalRow = await db
    .select({ value: sql<string>`coalesce(sum(${stockBalances.stockValue}), 0)`, n: count() })
    .from(stockBalances)
    .where(
      and(
        eq(stockBalances.tenantId, tenantId),
        sql`${stockBalances.quantity} > 0`,
        sql`not exists (
          select 1 from stock_ledger sl
          where sl.product_id = stock_balances.product_id
            and sl.warehouse_id = stock_balances.warehouse_id
            and sl.txn_date >= ${since}
        )`,
      ),
    );

  return {
    sinceDays,
    totalValue: money(num(totalRow[0]?.value)),
    totalCount: totalRow[0]?.n ?? 0,
    items: rows.map((r) => ({
      productId: r.productId,
      productName: r.productName,
      sku: r.sku,
      warehouseName: r.warehouseName,
      quantity: num(r.quantity),
      stockValue: money(num(r.stockValue)),
    })),
  };
}

/* ------------------------------------------------------------------ */
/* Payables — real, from purchase invoices. Aging buckets + top          */
/* suppliers by outstanding.                                            */
/* ------------------------------------------------------------------ */

export async function getPayables(tenantId: string, limit = 10) {
  const outstanding = sql`${purchaseInvoices.invoiceTotal} - ${purchaseInvoices.paidAmount}`;
  const baseWhere = and(
    eq(purchaseInvoices.tenantId, tenantId),
    isNull(purchaseInvoices.deletedAt),
    sql`${purchaseInvoices.status} not in ('DRAFT', 'CANCELLED')`,
    sql`${outstanding} > 0`,
  );

  const bucket = (label: string, whenSql: SQL) =>
    db.select({ value: sql<string>`coalesce(sum(${outstanding}), 0)` }).from(purchaseInvoices).where(and(baseWhere, whenSql));

  const [[totalRow], [current], [b1], [b2], [b3], [b4], supplierRows] = await Promise.all([
    db.select({ value: sql<string>`coalesce(sum(${outstanding}), 0)`, n: count() }).from(purchaseInvoices).where(baseWhere),
    bucket('current', sql`${purchaseInvoices.dueDate} is null or ${purchaseInvoices.dueDate} >= current_date`),
    bucket('0-30', sql`${purchaseInvoices.dueDate} < current_date and ${purchaseInvoices.dueDate} >= current_date - interval '30 days'`),
    bucket('31-60', sql`${purchaseInvoices.dueDate} < current_date - interval '30 days' and ${purchaseInvoices.dueDate} >= current_date - interval '60 days'`),
    bucket('61-90', sql`${purchaseInvoices.dueDate} < current_date - interval '60 days' and ${purchaseInvoices.dueDate} >= current_date - interval '90 days'`),
    bucket('90+', sql`${purchaseInvoices.dueDate} < current_date - interval '90 days'`),
    db
      .select({
        supplierId: suppliers.id,
        supplierName: suppliers.supplierName,
        outstanding: sql<string>`coalesce(sum(${outstanding}), 0)`,
        overdue: sql<string>`coalesce(sum(case when ${purchaseInvoices.dueDate} < current_date then ${outstanding} else 0 end), 0)`,
        invoiceCount: count(),
      })
      .from(purchaseInvoices)
      .innerJoin(suppliers, eq(suppliers.id, purchaseInvoices.supplierId))
      .where(baseWhere)
      .groupBy(suppliers.id, suppliers.supplierName)
      .orderBy(desc(sql`coalesce(sum(${outstanding}), 0)`))
      .limit(limit),
  ]);

  return {
    total: money(num(totalRow?.value)),
    invoiceCount: totalRow?.n ?? 0,
    overdue: money(num(b1?.value) + num(b2?.value) + num(b3?.value) + num(b4?.value)),
    aging: {
      current: money(num(current?.value)),
      d0to30: money(num(b1?.value)),
      d31to60: money(num(b2?.value)),
      d61to90: money(num(b3?.value)),
      d90plus: money(num(b4?.value)),
    },
    topSuppliers: supplierRows.map((s) => ({
      supplierId: s.supplierId,
      supplierName: s.supplierName,
      outstanding: money(num(s.outstanding)),
      overdue: money(num(s.overdue)),
      invoiceCount: s.invoiceCount,
    })),
  };
}

/* ------------------------------------------------------------------ */
/* Top 10s                                                             */
/* ------------------------------------------------------------------ */

export async function getTopCustomers(tenantId: string, f: MdDashboardFilters, limit = 10) {
  const conditions: SQL[] = [
    eq(opportunities.tenantId, tenantId),
    isNull(opportunities.deletedAt),
    sql`exists (select 1 from lead_stages s where s.id = ${opportunities.stageId} and s.behaviour = 'CONVERTED')`,
  ];
  if (f.dateFrom) conditions.push(gte(opportunities.wonAt, new Date(f.dateFrom)));
  if (f.dateTo) conditions.push(lte(opportunities.wonAt, endOfDay(f.dateTo)));

  const rows = await db
    .select({
      customerId: customers.id,
      customerName: customers.customerName,
      revenue: sql<string>`coalesce(sum(${opportunities.closedValue}), 0)`,
      orders: count(),
    })
    .from(opportunities)
    .innerJoin(customers, eq(customers.id, opportunities.customerId))
    .where(and(...conditions))
    .groupBy(customers.id, customers.customerName)
    .orderBy(desc(sql`coalesce(sum(${opportunities.closedValue}), 0)`))
    .limit(limit);

  return rows.map((r) => ({ customerId: r.customerId, customerName: r.customerName, revenue: money(num(r.revenue)), orders: r.orders }));
}

export async function getTopSuppliers(tenantId: string, f: MdDashboardFilters, limit = 10) {
  const conditions: SQL[] = [eq(purchaseOrders.tenantId, tenantId), isNull(purchaseOrders.deletedAt), sql`${purchaseOrders.status} not in ('DRAFT', 'CANCELLED')`];
  if (f.dateFrom) conditions.push(gte(purchaseOrders.poDate, f.dateFrom));
  if (f.dateTo) conditions.push(lte(purchaseOrders.poDate, f.dateTo));

  const rows = await db
    .select({
      supplierId: suppliers.id,
      supplierName: suppliers.supplierName,
      purchase: sql<string>`coalesce(sum(${purchaseOrders.grandTotal}), 0)`,
      orders: count(),
      outstanding: sql<string>`coalesce((
        select sum(pi.invoice_total - pi.paid_amount) from purchase_invoices pi
        where pi.supplier_id = ${suppliers.id} and pi.deleted_at is null
          and pi.status not in ('DRAFT', 'CANCELLED') and pi.invoice_total - pi.paid_amount > 0
      ), 0)`,
    })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(and(...conditions))
    .groupBy(suppliers.id, suppliers.supplierName)
    .orderBy(desc(sql`coalesce(sum(${purchaseOrders.grandTotal}), 0)`))
    .limit(limit);

  return rows.map((r) => ({
    supplierId: r.supplierId,
    supplierName: r.supplierName,
    purchase: money(num(r.purchase)),
    orders: r.orders,
    outstanding: money(num(r.outstanding)),
  }));
}

/* ------------------------------------------------------------------ */
/* Alerts and the Action Center                                        */
/* ------------------------------------------------------------------ */

export interface MdAlert {
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  category: string;
  message: string;
  value: number | null;
  route: string;
  /** impact (financial weight) × urgency, for the Action Center's ordering. */
  score: number;
}

async function buildAlerts(
  tenantId: string,
  visibility: MdVisibility,
  payables: Awaited<ReturnType<typeof getPayables>>,
  deadStock: Awaited<ReturnType<typeof getDeadStock>>,
): Promise<MdAlert[]> {
  const alerts: MdAlert[] = [];

  if (visibility.inventory) {
    const stock = await getStockSummary(tenantId);
    if (stock.outOfStockCount > 0) {
      alerts.push({
        severity: 'CRITICAL',
        category: 'Inventory',
        message: `${stock.outOfStockCount} product(s) out of stock`,
        value: stock.outOfStockCount,
        route: '/inventory/stock',
        score: stock.outOfStockCount * 10,
      });
    }
    if (stock.lowStockCount > 0) {
      alerts.push({
        severity: 'WARNING',
        category: 'Inventory',
        message: `${stock.lowStockCount} product(s) at or below reorder level`,
        value: stock.lowStockCount,
        route: '/inventory/stock',
        score: stock.lowStockCount * 3,
      });
    }
    if (deadStock.totalCount > 0) {
      alerts.push({
        severity: 'WARNING',
        category: 'Inventory',
        message: `₹${deadStock.totalValue} in dead stock — no movement in ${deadStock.sinceDays} days`,
        value: Number(deadStock.totalValue),
        route: '/inventory/stock',
        score: Number(deadStock.totalValue) / 1000,
      });
    }
  }

  if (visibility.purchase) {
    if (Number(payables.overdue) > 0) {
      alerts.push({
        severity: 'CRITICAL',
        category: 'Purchase',
        message: `₹${payables.overdue} overdue to suppliers`,
        value: Number(payables.overdue),
        route: '/purchase/invoices',
        score: Number(payables.overdue) / 1000 + 20,
      });
    }

    const [pendingApproval] = await db
      .select({ n: count() })
      .from(purchaseOrders)
      .where(and(eq(purchaseOrders.tenantId, tenantId), isNull(purchaseOrders.deletedAt), eq(purchaseOrders.status, 'PENDING_APPROVAL')));
    if ((pendingApproval?.n ?? 0) > 0) {
      alerts.push({
        severity: 'WARNING',
        category: 'Purchase',
        message: `${pendingApproval!.n} purchase order(s) awaiting approval`,
        value: pendingApproval!.n,
        route: '/purchase/orders',
        score: pendingApproval!.n * 4,
      });
    }
  }

  if (visibility.marketing) {
    // Same unjoined-query pitfall as above: `.from(campaigns)` has no join, so
    // `${campaigns.id}` inside the correlated subquery would render as bare
    // `"id"` and resolve against campaign_expenses' own id column instead of
    // the outer campaign — literal `campaigns.id` avoids that.
    const overBudget = await db
      .select({ n: count() })
      .from(campaigns)
      .where(
        and(
          eq(campaigns.tenantId, tenantId),
          isNull(campaigns.deletedAt),
          sql`${campaigns.plannedBudget} > 0`,
          sql`(
            select coalesce(sum(e.amount), 0) from campaign_expenses e
            where e.campaign_id = campaigns.id and e.status = 'POSTED' and e.deleted_at is null
          ) > ${campaigns.plannedBudget}`,
        ),
      );
    if ((overBudget[0]?.n ?? 0) > 0) {
      alerts.push({
        severity: 'WARNING',
        category: 'Marketing',
        message: `${overBudget[0]!.n} campaign(s) have exceeded their planned budget`,
        value: overBudget[0]!.n,
        route: '/marketing/campaigns',
        score: overBudget[0]!.n * 5,
      });
    }
  }

  if (visibility.crm) {
    const weekAhead = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    const [closingSoon] = await db
      .select({ n: count(), value: sql<string>`coalesce(sum(${opportunities.expectedValue}), 0)` })
      .from(opportunities)
      .where(
        and(
          eq(opportunities.tenantId, tenantId),
          isNull(opportunities.deletedAt),
          sql`not exists (select 1 from lead_stages s where s.id = ${opportunities.stageId} and s.behaviour in ('CONVERTED', 'LOST'))`,
          sql`${opportunities.expectedClosingDate} is not null and ${opportunities.expectedClosingDate} <= ${weekAhead}`,
          sql`${opportunities.expectedValue} >= 100000`,
        ),
      );
    if ((closingSoon?.n ?? 0) > 0) {
      alerts.push({
        severity: 'INFO',
        category: 'Sales',
        message: `${closingSoon!.n} high-value opportunit${closingSoon!.n === 1 ? 'y' : 'ies'} (₹${money(num(closingSoon!.value))}) expected to close this week`,
        value: num(closingSoon!.value),
        route: '/crm/pipeline',
        score: num(closingSoon!.value) / 1000 + 8,
      });
    }
  }

  return alerts.sort((a, b) => b.score - a.score);
}

/* ------------------------------------------------------------------ */
/* Business Health Score — transparent, weighted, and built only from   */
/* components this system can actually measure today.                  */
/* ------------------------------------------------------------------ */

export interface HealthComponent {
  key: string;
  label: string;
  weight: number;
  score: number; // 0-100
}

function computeHealthScore(components: HealthComponent[]): { score: number; status: string; components: HealthComponent[] } {
  const totalWeight = components.reduce((s, c) => s + c.weight, 0);
  const weighted = totalWeight === 0 ? 0 : components.reduce((s, c) => s + c.score * c.weight, 0) / totalWeight;
  const score = Math.round(Math.max(0, Math.min(100, weighted)));
  const status = score >= 85 ? 'Excellent' : score >= 65 ? 'Healthy' : score >= 40 ? 'Attention' : 'Critical';
  return { score, status, components };
}

/* ------------------------------------------------------------------ */
/* The full composer                                                   */
/* ------------------------------------------------------------------ */

export async function getMdDashboard(tenantId: string, f: MdDashboardFilters, visibility: MdVisibility) {
  const purchaseRange: DashboardRange = { dateFrom: f.dateFrom, dateTo: f.dateTo, warehouseId: f.warehouseId };
  const crmFilters = { dateFrom: f.dateFrom, dateTo: f.dateTo, assignedTo: f.assignedTo };

  const [executiveKpis, revenueTrend, salesPerformance, crm, marketing, purchase, inventory, warehouseComparison, deadStock, payables, topCustomers, topSuppliers] =
    await Promise.all([
      getExecutiveKpis(tenantId, f, visibility),
      getRevenueTrend(tenantId, f),
      getSalesPerformance(tenantId, f),
      visibility.crm ? getCrmDashboard(tenantId, crmFilters) : null,
      visibility.marketing ? getMarketingDashboard(tenantId, { dateFrom: f.dateFrom, dateTo: f.dateTo }) : null,
      visibility.purchase
        ? Promise.all([getPurchaseSummary(tenantId, purchaseRange), getPurchaseBySupplier(tenantId, purchaseRange, 5)]).then(([summary, bySupplier]) => ({
            summary,
            bySupplier,
          }))
        : null,
      visibility.inventory
        ? Promise.all([getStockSummary(tenantId, f.warehouseId), getStockValueByWarehouse(tenantId), getStockValueByCategory(tenantId, 8), getLowStockItems(tenantId, 8)]).then(
            ([summary, byWarehouse, byCategory, lowStock]) => ({ summary, byWarehouse, byCategory, lowStock }),
          )
        : null,
      visibility.inventory ? getWarehouseComparison(tenantId) : Promise.resolve([]),
      visibility.inventory ? getDeadStock(tenantId) : Promise.resolve({ sinceDays: 90, totalValue: '0.00', totalCount: 0, items: [] }),
      visibility.purchase ? getPayables(tenantId, 8) : Promise.resolve(null),
      visibility.crm ? getTopCustomers(tenantId, f, 10) : Promise.resolve([]),
      visibility.purchase ? getTopSuppliers(tenantId, f, 10) : Promise.resolve([]),
    ]);

  const alerts = await buildAlerts(tenantId, visibility, payables ?? { total: '0.00', invoiceCount: 0, overdue: '0.00', aging: { current: '0.00', d0to30: '0.00', d31to60: '0.00', d61to90: '0.00', d90plus: '0.00' }, topSuppliers: [] }, deadStock);
  const actionCenter = alerts.filter((a) => a.severity !== 'INFO').slice(0, 8);

  const stockSummary = inventory?.summary;
  const inventoryHealthScore = stockSummary
    ? stockSummary.activeProducts === 0
      ? 100
      : Math.max(0, 100 - ((stockSummary.lowStockCount + stockSummary.outOfStockCount * 2 + deadStock.totalCount) / stockSummary.activeProducts) * 100)
    : null;

  const paymentDisciplineScore = purchase
    ? (() => {
        const outstanding = Number(payables?.total ?? '0');
        const overdue = Number(payables?.overdue ?? '0');
        if (outstanding === 0) return 100;
        return Math.max(0, round2((1 - overdue / outstanding) * 100));
      })()
    : null;

  const marketingRoiScore = marketing?.kpis.roi !== null && marketing?.kpis.roi !== undefined
    ? Math.max(0, Math.min(100, 50 + (marketing.kpis.roi as number) / 4))
    : null;

  const revenueGrowthScore =
    executiveKpis.revenue.growthPercent === null ? null : Math.max(0, Math.min(100, 50 + executiveKpis.revenue.growthPercent));

  const pipelineWinRateScore = salesPerformance.kpis.conversionRate;

  const components: HealthComponent[] = [];
  if (revenueGrowthScore !== null) components.push({ key: 'revenueGrowth', label: 'Revenue Growth', weight: 25, score: revenueGrowthScore });
  components.push({ key: 'salesConversion', label: 'Sales Conversion', weight: 20, score: pipelineWinRateScore });
  if (inventoryHealthScore !== null) components.push({ key: 'inventoryHealth', label: 'Inventory Health', weight: 20, score: inventoryHealthScore });
  if (paymentDisciplineScore !== null) components.push({ key: 'paymentDiscipline', label: 'Supplier Payment Discipline', weight: 15, score: paymentDisciplineScore });
  if (marketingRoiScore !== null) components.push({ key: 'marketingRoi', label: 'Marketing ROI', weight: 20, score: marketingRoiScore });

  const businessHealth = computeHealthScore(components);

  return {
    generatedAt: new Date().toISOString(),
    fyLabel: revenueTrend.fyLabel,
    executiveKpis,
    revenueTrend,
    salesPerformance,
    crm: crm ? { ...crm, restricted: false } : { restricted: true },
    marketing: marketing ? { ...marketing, restricted: false } : { restricted: true },
    purchase: purchase ? { ...purchase, restricted: false } : { restricted: true },
    inventory: inventory ? { ...inventory, restricted: false } : { restricted: true },
    warehouseComparison,
    deadStock,
    payables: payables ? { ...payables, restricted: false } : { restricted: true },
    topCustomers,
    topSuppliers,
    topCampaigns: marketing?.topCampaigns ?? [],
    alerts,
    actionCenter,
    businessHealth,
    /**
     * Modules the spec asks for that this system does not yet track, listed
     * explicitly rather than rendered as zeros. A missing "Payroll" card that
     * silently reads ₹0 would tell the MD the company has no payroll, which
     * is a materially false statement — this says instead that the figure
     * isn't tracked, which is the true one.
     */
    notAvailable: {
      receivables: 'No sales invoicing / accounts-receivable module exists yet — only purchase-side payables are tracked.',
      hrms: 'No HR module exists yet — employees, attendance and leave are not tracked.',
      payroll: 'No payroll module exists yet.',
      logistics: 'No shipment/delivery tracking module exists yet.',
      cashFlow: 'No bank/cash ledger exists yet — only supplier payables are tracked.',
      targetVsAchievement: 'No budget/quota/target module exists yet — sales and purchase figures shown are actuals only.',
    },
  };
}
