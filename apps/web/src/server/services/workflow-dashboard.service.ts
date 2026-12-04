import { sql } from 'drizzle-orm';
import { db } from '../db';
import { deliveryPlanBoard } from './delivery-plan.service';

/*
 * "Where is everything, and what needs doing?" for the module dashboards.
 *
 * Each module returns its flow as numbered steps (how many documents are
 * waiting at each one) plus a short to-do list for today. Read-only counts
 * over the existing tables; nothing here changes any document.
 */

export type WorkflowModule = 'PURCHASE' | 'SALES' | 'INVENTORY' | 'HRMS';

export interface WorkflowStep {
  key: string;
  label: string;
  hint: string;
  count: number;
  /** Optional money/quantity shown under the count. */
  amount?: number;
  route: string;
  queryParams?: Record<string, string>;
}

export interface WorkflowAction {
  key: string;
  tone: 'danger' | 'warning' | 'info';
  text: string;
  count: number;
  amount?: number;
  route: string;
  queryParams?: Record<string, string>;
}

/** A headline figure at the top of the dashboard. */
export interface WorkflowKpi {
  key: string;
  label: string;
  value: number;
  /** Money (₹) rather than a count. */
  money: boolean;
  hint: string;
  tone?: 'danger' | 'warning' | 'good';
  route: string;
  queryParams?: Record<string, string>;
}

/** One thing to set up before the module can be used. */
export interface SetupStep {
  key: string;
  label: string;
  hint: string;
  count: number;
  done: boolean;
  route: string;
  queryParams?: Record<string, string>;
}

type Row = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);

async function one(query: ReturnType<typeof sql>): Promise<Row> {
  const result = await db.execute(query);
  return (result.rows[0] ?? {}) as Row;
}

async function setupCounts(tenantId: string) {
  return one(sql`
    select
      (select count(*)::int from uoms where tenant_id = ${tenantId} and deleted_at is null) as uoms,
      (select count(*)::int from suppliers where tenant_id = ${tenantId} and deleted_at is null) as suppliers,
      (select count(*)::int from products where tenant_id = ${tenantId} and deleted_at is null) as products,
      (select count(*)::int from warehouses where tenant_id = ${tenantId} and deleted_at is null) as warehouses,
      (select count(*)::int from customers where tenant_id = ${tenantId} and deleted_at is null) as customers,
      (select count(*)::int from opening_stocks where tenant_id = ${tenantId} and deleted_at is null) as opening_stocks,
      (select count(*)::int from employees where tenant_id = ${tenantId} and deleted_at is null) as employees,
      (select count(*)::int from shifts where tenant_id = ${tenantId} and is_active) as shifts,
      (select count(*)::int from holidays where tenant_id = ${tenantId} and deleted_at is null) as holidays,
      (select count(*)::int from hr_salary_structures where tenant_id = ${tenantId} and deleted_at is null) as salary_structures
  `);
}

const step = (key: string, label: string, hint: string, count: number, route: string, queryParams?: Record<string, string>): SetupStep => ({
  key,
  label,
  hint,
  count,
  done: count > 0,
  route,
  queryParams,
});

const todayIst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export async function workflowDashboard(tenantId: string, module: WorkflowModule) {
  switch (module) {
    case 'PURCHASE':
      return purchaseFlow(tenantId);
    case 'SALES':
      return salesFlow(tenantId);
    case 'INVENTORY':
      return stockFlow(tenantId);
    case 'HRMS':
      return hrFlow(tenantId);
  }
}

async function purchaseFlow(tenantId: string) {
  const today = todayIst();
  const r = await one(sql`
    select
      (select count(*)::int from purchase_requisitions where tenant_id = ${tenantId} and deleted_at is null and status in ('SUBMITTED', 'PENDING_APPROVAL')) as pr_pending,
      (select count(*)::int from purchase_requisitions where tenant_id = ${tenantId} and deleted_at is null and status = 'APPROVED') as pr_approved,
      (select count(*)::int from rfqs where tenant_id = ${tenantId} and deleted_at is null and status in ('SENT', 'PARTIALLY_RESPONDED')) as rfq_open,
      (select count(*)::int from supplier_quotations where tenant_id = ${tenantId} and deleted_at is null and status in ('RECEIVED', 'UNDER_REVIEW')) as sq_review,
      (select count(*)::int from purchase_orders where tenant_id = ${tenantId} and deleted_at is null and status in ('DRAFT')) as po_draft,
      (select count(*)::int from purchase_orders where tenant_id = ${tenantId} and deleted_at is null and status in ('SUBMITTED', 'PENDING_APPROVAL')) as po_approval,
      (select count(*)::int from purchase_orders where tenant_id = ${tenantId} and deleted_at is null and status in ('APPROVED', 'PARTIALLY_RECEIVED')) as po_open,
      (select coalesce(sum(grand_total), 0) from purchase_orders where tenant_id = ${tenantId} and deleted_at is null and status in ('APPROVED', 'PARTIALLY_RECEIVED')) as po_open_value,
      (select count(*)::int from purchase_orders where tenant_id = ${tenantId} and deleted_at is null and status in ('APPROVED', 'PARTIALLY_RECEIVED') and expected_delivery_date < ${today}) as po_late,
      (select count(*)::int from goods_receipt_notes g where g.tenant_id = ${tenantId} and g.deleted_at is null and g.status = 'POSTED'
         and not exists (select 1 from purchase_invoices pi where pi.grn_id = g.id and pi.status <> 'CANCELLED' and pi.deleted_at is null)) as grn_unbilled,
      (select count(*)::int from purchase_invoices where tenant_id = ${tenantId} and deleted_at is null and status in ('DRAFT', 'RECEIVED')) as inv_verify,
      (select count(*)::int from purchase_invoices where tenant_id = ${tenantId} and deleted_at is null and status in ('VERIFIED', 'PARTIALLY_PAID')) as inv_unpaid,
      (select coalesce(sum(invoice_total - paid_amount), 0) from purchase_invoices where tenant_id = ${tenantId} and deleted_at is null and status in ('VERIFIED', 'PARTIALLY_PAID')) as inv_unpaid_amount,
      (select count(*)::int from purchase_invoices where tenant_id = ${tenantId} and deleted_at is null and status in ('VERIFIED', 'PARTIALLY_PAID') and due_date < ${today}) as inv_overdue,
      (select coalesce(sum(invoice_total - paid_amount), 0) from purchase_invoices where tenant_id = ${tenantId} and deleted_at is null and status in ('VERIFIED', 'PARTIALLY_PAID') and due_date < ${today}) as inv_overdue_amount
  `);

  const steps: WorkflowStep[] = [
    { key: 'pr', label: 'Requisition', hint: 'waiting for approval', count: n(r.pr_pending), route: '/purchase/requisitions' },
    { key: 'rfq', label: 'RFQ', hint: 'waiting for supplier prices', count: n(r.rfq_open), route: '/purchase/rfqs' },
    { key: 'sq', label: 'Quotations', hint: 'to compare and decide', count: n(r.sq_review), route: '/purchase/quotations' },
    { key: 'po', label: 'Purchase Order', hint: 'goods still to come', count: n(r.po_open), amount: n(r.po_open_value), route: '/purchase/orders' },
    { key: 'grn', label: 'Material Inward', hint: 'received, not billed', count: n(r.grn_unbilled), route: '/purchase/grns' },
    { key: 'inv', label: 'Purchase Invoice', hint: 'to verify', count: n(r.inv_verify), route: '/purchase/invoices' },
    { key: 'pay', label: 'Payment', hint: 'bills to pay', count: n(r.inv_unpaid), amount: n(r.inv_unpaid_amount), route: '/purchase/invoices' },
  ];
  const actions: WorkflowAction[] = [
    { key: 'po_approval', tone: 'warning', text: 'purchase orders waiting for approval', count: n(r.po_approval), route: '/purchase/orders' },
    { key: 'pr_approval', tone: 'warning', text: 'requisitions waiting for approval', count: n(r.pr_pending), route: '/purchase/requisitions' },
    { key: 'pr_approved', tone: 'info', text: 'approved requisitions to order', count: n(r.pr_approved), route: '/purchase/requisitions' },
    { key: 'po_late', tone: 'danger', text: 'purchase orders past their delivery date', count: n(r.po_late), route: '/reports/pending-purchase-orders' },
    { key: 'grn_unbilled', tone: 'warning', text: 'goods received but supplier bill not entered', count: n(r.grn_unbilled), route: '/purchase/grns' },
    { key: 'inv_overdue', tone: 'danger', text: 'supplier bills overdue for payment', count: n(r.inv_overdue), amount: n(r.inv_overdue_amount), route: '/reports/supplier-outstanding' },
    { key: 'po_draft', tone: 'info', text: 'draft purchase orders not yet submitted', count: n(r.po_draft), route: '/purchase/orders' },
  ].filter((a) => a.count > 0) as WorkflowAction[];

  const [m, c] = await Promise.all([
    one(sql`
      select
        (select coalesce(sum(invoice_total), 0) from purchase_invoices where tenant_id = ${tenantId} and deleted_at is null and status not in ('DRAFT', 'CANCELLED')
           and date_trunc('month', invoice_date) = date_trunc('month', ${today}::date)) as month_purchase,
        (select count(*)::int from purchase_orders where tenant_id = ${tenantId} and deleted_at is null) as po_count,
        (select count(*)::int from purchase_invoices where tenant_id = ${tenantId} and deleted_at is null) as inv_count
    `),
    setupCounts(tenantId),
  ]);
  const kpis: WorkflowKpi[] = [
    { key: 'month', label: 'Purchased this month', value: n(m.month_purchase), money: true, hint: 'supplier bills entered', route: '/reports/purchase-register' },
    { key: 'receive', label: 'Goods to receive', value: n(r.po_open_value), money: true, hint: `${n(r.po_open)} open purchase orders`, route: '/reports/pending-purchase-orders' },
    { key: 'pay', label: 'To pay suppliers', value: n(r.inv_unpaid_amount), money: true, hint: `${n(r.inv_unpaid)} unpaid bills`, route: '/reports/supplier-outstanding' },
    { key: 'overdue', label: 'Overdue to pay', value: n(r.inv_overdue_amount), money: true, hint: `${n(r.inv_overdue)} bills past due date`, tone: n(r.inv_overdue) > 0 ? 'danger' : 'good', route: '/reports/supplier-outstanding' },
  ];
  const setup = [
    step('uoms', 'Units of measure', 'Nos, Kg, Tons, Mtr...', n(c.uoms), '/purchase/uoms'),
    step('suppliers', 'Suppliers', 'Who you buy from', n(c.suppliers), '/purchase/suppliers'),
    step('products', 'Products', 'Items you buy and stock', n(c.products), '/purchase/products'),
    step('warehouses', 'Warehouse', 'Where goods are received', n(c.warehouses), '/purchase/warehouses'),
    step('first_po', 'First purchase order', 'Order from a supplier', n(m.po_count), '/purchase/orders/new'),
  ];
  return { module: 'PURCHASE' as const, steps, actions, kpis, setup, hasActivity: n(m.po_count) + n(m.inv_count) > 0 };
}

async function salesFlow(tenantId: string) {
  const today = todayIst();
  const [r, plan] = await Promise.all([
    one(sql`
      select
        (select count(*)::int from quotations where tenant_id = ${tenantId} and deleted_at is null and status in ('DRAFT', 'SENT')) as q_open,
        (select count(*)::int from quotations where tenant_id = ${tenantId} and deleted_at is null and status = 'SENT' and valid_until < ${today}) as q_expired,
        (select count(*)::int from sale_orders where tenant_id = ${tenantId} and deleted_at is null and status = 'PENDING_APPROVAL') as so_approval,
        (select count(*)::int from sale_orders where tenant_id = ${tenantId} and deleted_at is null and status in ('CONFIRMED', 'PARTIALLY_FULFILLED')) as so_open,
        (select coalesce(sum(grand_total), 0) from sale_orders where tenant_id = ${tenantId} and deleted_at is null and status in ('CONFIRMED', 'PARTIALLY_FULFILLED')) as so_open_value,
        (select count(*)::int from deliveries d where d.tenant_id = ${tenantId} and d.deleted_at is null and d.status = 'POSTED'
           and not exists (select 1 from sales_invoices si where si.delivery_id = d.id and si.status <> 'CANCELLED' and si.deleted_at is null)) as dl_unbilled,
        (select count(*)::int from sales_invoices where tenant_id = ${tenantId} and deleted_at is null and status = 'DRAFT') as si_draft,
        (select count(*)::int from sales_invoices where tenant_id = ${tenantId} and deleted_at is null and status in ('ISSUED', 'PARTIALLY_PAID')) as si_unpaid,
        (select coalesce(sum(invoice_total - paid_amount), 0) from sales_invoices where tenant_id = ${tenantId} and deleted_at is null and status in ('ISSUED', 'PARTIALLY_PAID')) as si_unpaid_amount,
        (select count(*)::int from sales_invoices where tenant_id = ${tenantId} and deleted_at is null and status in ('ISSUED', 'PARTIALLY_PAID') and due_date < ${today}) as si_overdue,
        (select coalesce(sum(invoice_total - paid_amount), 0) from sales_invoices where tenant_id = ${tenantId} and deleted_at is null and status in ('ISSUED', 'PARTIALLY_PAID') and due_date < ${today}) as si_overdue_amount
    `),
    deliveryPlanBoard(tenantId, {}),
  ]);

  const steps: WorkflowStep[] = [
    { key: 'q', label: 'Quotation', hint: 'open offers', count: n(r.q_open), route: '/sales/quotations' },
    { key: 'so', label: 'Sales Order', hint: 'confirmed, not fully delivered', count: n(r.so_open), amount: n(r.so_open_value), route: '/sales/orders' },
    { key: 'plan', label: 'Delivery Plan', hint: 'lots due in 7 days', count: plan.summary.overdue + plan.summary.today + plan.summary.thisWeek, route: '/sales/delivery-plan' },
    { key: 'dl', label: 'Delivery', hint: 'dispatched, not invoiced', count: n(r.dl_unbilled), route: '/sales/deliveries' },
    { key: 'si', label: 'Invoice & Receipt', hint: 'payment to collect', count: n(r.si_unpaid), amount: n(r.si_unpaid_amount), route: '/sales/invoices' },
  ];
  const actions: WorkflowAction[] = [
    { key: 'dl_overdue', tone: 'danger', text: 'deliveries overdue', count: plan.summary.overdue, route: '/sales/delivery-plan' },
    { key: 'dl_today', tone: 'warning', text: 'deliveries due today', count: plan.summary.today, route: '/sales/delivery-plan' },
    { key: 'dl_short', tone: 'warning', text: 'planned deliveries short of stock', count: plan.summary.shortOfStock, route: '/sales/delivery-plan' },
    { key: 'so_approval', tone: 'warning', text: 'sales orders waiting for approval', count: n(r.so_approval), route: '/sales/orders' },
    { key: 'dl_unbilled', tone: 'warning', text: 'deliveries not yet invoiced', count: n(r.dl_unbilled), route: '/sales/invoices/new' },
    { key: 'si_overdue', tone: 'danger', text: 'customer invoices overdue', count: n(r.si_overdue), amount: n(r.si_overdue_amount), route: '/reports/customer-outstanding' },
    { key: 'q_expired', tone: 'info', text: 'quotations past their validity, no reply', count: n(r.q_expired), route: '/sales/quotations' },
    { key: 'si_draft', tone: 'info', text: 'draft invoices not issued', count: n(r.si_draft), route: '/sales/invoices' },
  ].filter((a) => a.count > 0) as WorkflowAction[];

  const [m, c] = await Promise.all([
    one(sql`
      select
        (select coalesce(sum(invoice_total), 0) from sales_invoices where tenant_id = ${tenantId} and deleted_at is null and status not in ('DRAFT', 'CANCELLED')
           and date_trunc('month', invoice_date) = date_trunc('month', ${today}::date)) as month_sales,
        (select coalesce(sum(amount), 0) from sales_invoice_payments where tenant_id = ${tenantId}
           and date_trunc('month', payment_date) = date_trunc('month', ${today}::date)) as month_collected,
        (select count(*)::int from sale_orders where tenant_id = ${tenantId} and deleted_at is null) as so_count,
        (select count(*)::int from quotations where tenant_id = ${tenantId} and deleted_at is null) as q_count
    `),
    setupCounts(tenantId),
  ]);
  const kpis: WorkflowKpi[] = [
    { key: 'month', label: 'Sales this month', value: n(m.month_sales), money: true, hint: `₹ collected this month: ${Math.round(n(m.month_collected)).toLocaleString('en-IN')}`, route: '/reports/sales-register' },
    { key: 'deliver', label: 'Orders to deliver', value: n(r.so_open_value), money: true, hint: `${n(r.so_open)} open sales orders`, route: '/sales/delivery-plan' },
    { key: 'collect', label: 'To collect', value: n(r.si_unpaid_amount), money: true, hint: `${n(r.si_unpaid)} unpaid invoices`, route: '/reports/customer-outstanding' },
    { key: 'overdue', label: 'Overdue to collect', value: n(r.si_overdue_amount), money: true, hint: `${n(r.si_overdue)} invoices past due date`, tone: n(r.si_overdue) > 0 ? 'danger' : 'good', route: '/reports/customer-outstanding' },
  ];
  const setup = [
    step('uoms', 'Units of measure', 'Nos, Kg, Tons, Mtr...', n(c.uoms), '/purchase/uoms'),
    step('customers', 'Customers', 'Who you sell to', n(c.customers), '/crm/customers'),
    step('products', 'Products', 'Items you sell', n(c.products), '/purchase/products'),
    step('warehouses', 'Warehouse', 'Where goods are dispatched from', n(c.warehouses), '/purchase/warehouses'),
    step('first_so', 'First sales order', 'Confirm an order from a customer', n(m.so_count), '/sales/orders/new'),
  ];
  return { module: 'SALES' as const, steps, actions, kpis, setup, hasActivity: n(m.so_count) + n(m.q_count) > 0 };
}

async function stockFlow(tenantId: string) {
  const r = await one(sql`
    with bal as (
      select p.id, p.reorder_level, coalesce(sum(b.quantity), 0) as qty
      from products p left join stock_balances b on b.product_id = p.id and b.tenant_id = p.tenant_id
      where p.tenant_id = ${tenantId} and p.deleted_at is null
      group by p.id
    )
    select
      (select count(*)::int from bal where qty <= 0) as out_of_stock,
      (select count(*)::int from bal where qty > 0 and reorder_level > 0 and qty <= reorder_level) as low_stock,
      (select coalesce(sum(quantity * avg_unit_cost), 0) from stock_balances where tenant_id = ${tenantId}) as stock_value,
      (select count(*)::int from stock_transfers where tenant_id = ${tenantId} and deleted_at is null and status in ('DRAFT', 'APPROVED')) as tr_to_send,
      (select count(*)::int from stock_transfers where tenant_id = ${tenantId} and deleted_at is null and status in ('DISPATCHED', 'PARTIALLY_RECEIVED')) as tr_in_transit,
      (select count(*)::int from stock_adjustments where tenant_id = ${tenantId} and deleted_at is null and status in ('DRAFT', 'PENDING_APPROVAL', 'APPROVED')) as adj_open,
      (select count(*)::int from stock_counts where tenant_id = ${tenantId} and deleted_at is null and status in ('DRAFT', 'IN_PROGRESS', 'PENDING_APPROVAL', 'APPROVED')) as cnt_open
  `);
  const steps: WorkflowStep[] = [
    { key: 'stock', label: 'Stock in hand', hint: 'total value', count: 0, amount: n(r.stock_value), route: '/inventory/stock' },
    { key: 'low', label: 'Low stock', hint: 'at or below reorder level', count: n(r.low_stock), route: '/reports/low-stock' },
    { key: 'out', label: 'Out of stock', hint: 'zero quantity', count: n(r.out_of_stock), route: '/inventory/stock' },
    { key: 'transit', label: 'Transfers', hint: 'on the way', count: n(r.tr_in_transit), route: '/inventory/transfers' },
    { key: 'adj', label: 'Adjustments', hint: 'not yet posted', count: n(r.adj_open), route: '/inventory/adjustments' },
    { key: 'count', label: 'Stock counts', hint: 'in progress', count: n(r.cnt_open), route: '/inventory/stock-counts' },
  ];
  const actions: WorkflowAction[] = [
    { key: 'low', tone: 'warning', text: 'items at or below reorder level: raise a requisition', count: n(r.low_stock), route: '/reports/low-stock' },
    { key: 'out', tone: 'danger', text: 'items out of stock', count: n(r.out_of_stock), route: '/inventory/stock' },
    { key: 'tr_send', tone: 'info', text: 'transfers to dispatch', count: n(r.tr_to_send), route: '/inventory/transfers' },
    { key: 'tr_receive', tone: 'warning', text: 'transfers to receive at the other warehouse', count: n(r.tr_in_transit), route: '/inventory/transfers' },
    { key: 'adj', tone: 'info', text: 'stock adjustments waiting to be approved or posted', count: n(r.adj_open), route: '/inventory/adjustments' },
  ].filter((a) => a.count > 0) as WorkflowAction[];

  const [m, c] = await Promise.all([
    one(sql`
      select
        (select count(distinct product_id)::int from stock_balances where tenant_id = ${tenantId} and quantity > 0) as items_in_stock,
        (select count(*)::int from stock_ledger where tenant_id = ${tenantId}) as movements
    `),
    setupCounts(tenantId),
  ]);
  const kpis: WorkflowKpi[] = [
    { key: 'value', label: 'Stock value', value: n(r.stock_value), money: true, hint: 'at average cost', route: '/reports/stock-valuation' },
    { key: 'items', label: 'Items in stock', value: n(m.items_in_stock), money: false, hint: 'products with quantity', route: '/inventory/stock' },
    { key: 'low', label: 'Low stock', value: n(r.low_stock), money: false, hint: 'at or below reorder level', tone: n(r.low_stock) > 0 ? 'warning' : 'good', route: '/reports/low-stock' },
    { key: 'out', label: 'Out of stock', value: n(r.out_of_stock), money: false, hint: 'zero quantity', tone: n(r.out_of_stock) > 0 ? 'danger' : 'good', route: '/inventory/stock' },
  ];
  const setup = [
    step('uoms', 'Units of measure', 'Nos, Kg, Tons, Mtr...', n(c.uoms), '/purchase/uoms'),
    step('warehouses', 'Warehouses', 'Godowns and stores', n(c.warehouses), '/purchase/warehouses'),
    step('products', 'Products', 'Items you keep in stock', n(c.products), '/purchase/products'),
    step('opening', 'Opening stock', 'Stock in hand on day one', n(c.opening_stocks), '/inventory/opening-stock'),
  ];
  return { module: 'INVENTORY' as const, steps, actions, kpis, setup, hasActivity: n(m.movements) > 0 };
}

async function hrFlow(tenantId: string) {
  const today = todayIst();
  const r = await one(sql`
    select
      (select count(*)::int from employees where tenant_id = ${tenantId} and deleted_at is null and is_active) as employees,
      (select count(*)::int from hr_attendance a join employees e on e.id = a.employee_id
         where a.tenant_id = ${tenantId} and a.attendance_date = ${today} and a.status in ('PRESENT', 'HALF_DAY', 'ON_OD')) as present,
      (select count(*)::int from hr_attendance a where a.tenant_id = ${tenantId} and a.attendance_date = ${today} and a.status = 'ON_LEAVE') as on_leave,
      (select count(*)::int from hr_attendance a where a.tenant_id = ${tenantId} and a.attendance_date = ${today} and a.status = 'ABSENT') as absent,
      (select count(*)::int from hr_attendance a where a.tenant_id = ${tenantId} and a.attendance_date = ${today} and a.status <> 'NOT_MARKED') as marked,
      (select count(*)::int from hr_leave_requests where tenant_id = ${tenantId} and deleted_at is null and status = 'PENDING') as leave_pending,
      (select count(*)::int from hr_on_duty_requests where tenant_id = ${tenantId} and deleted_at is null and status = 'PENDING')
        + (select count(*)::int from hr_permission_requests where tenant_id = ${tenantId} and deleted_at is null and status = 'PENDING')
        + (select count(*)::int from hr_overtime_claims where tenant_id = ${tenantId} and deleted_at is null and status = 'PENDING') as requests_pending,
      (select status::text from hr_payroll_runs where tenant_id = ${tenantId} and deleted_at is null and status <> 'CANCELLED'
         order by year desc, month desc limit 1) as last_run_status,
      (select to_char(make_date(year, month, 1), 'Mon YYYY') from hr_payroll_runs where tenant_id = ${tenantId} and deleted_at is null and status <> 'CANCELLED'
         order by year desc, month desc limit 1) as last_run_month
  `);
  const employees = n(r.employees);
  const notMarked = Math.max(0, employees - n(r.marked));
  const runStatus = (r.last_run_status as string | null) ?? null;
  const steps: WorkflowStep[] = [
    { key: 'emp', label: 'Employees', hint: 'active', count: employees, route: '/hrms/employees' },
    { key: 'att', label: 'Attendance today', hint: `${n(r.present)} present · ${n(r.absent)} absent`, count: n(r.marked), route: '/hrms/attendance' },
    { key: 'leave', label: 'Leave', hint: `${n(r.on_leave)} on leave today`, count: n(r.leave_pending), route: '/hrms/leave' },
    { key: 'req', label: 'OD / Permission / OT', hint: 'to approve', count: n(r.requests_pending), route: '/hrms/requests' },
    { key: 'pay', label: 'Payroll', hint: runStatus ? `${r.last_run_month}: ${runStatus.toLowerCase().replace(/_/g, ' ')}` : 'no run yet', count: 0, route: '/hrms/payroll' },
  ];
  const actions: WorkflowAction[] = ([
    { key: 'att', tone: 'warning', text: "employees' attendance not marked today", count: notMarked, route: '/hrms/attendance' },
    { key: 'leave', tone: 'warning', text: 'leave requests waiting for approval', count: n(r.leave_pending), route: '/hrms/approvals' },
    { key: 'req', tone: 'warning', text: 'OD, permission and overtime requests waiting', count: n(r.requests_pending), route: '/hrms/approvals' },
    ...(runStatus && ['CALCULATED', 'PENDING_APPROVAL'].includes(runStatus)
      ? [{ key: 'pay_approve', tone: 'warning' as const, text: `payroll for ${r.last_run_month} waiting for approval`, count: 1, route: '/hrms/payroll' }]
      : []),
    ...(runStatus === 'APPROVED' ? [{ key: 'pay_pay', tone: 'info' as const, text: `payroll for ${r.last_run_month} approved: mark as paid`, count: 1, route: '/hrms/payroll' }] : []),
  ] as WorkflowAction[]).filter((a) => a.count > 0);

  const c = await setupCounts(tenantId);
  const kpis: WorkflowKpi[] = [
    { key: 'emp', label: 'Active employees', value: employees, money: false, hint: 'on the rolls', route: '/hrms/employees' },
    { key: 'present', label: 'Present today', value: n(r.present), money: false, hint: `${n(r.absent)} absent · ${notMarked} not marked`, tone: notMarked > 0 ? 'warning' : 'good', route: '/hrms/attendance' },
    { key: 'leave', label: 'On leave today', value: n(r.on_leave), money: false, hint: `${n(r.leave_pending)} leave requests pending`, route: '/hrms/leave' },
    { key: 'approvals', label: 'Waiting for approval', value: n(r.leave_pending) + n(r.requests_pending), money: false, hint: 'leave, OD, permission, OT', tone: n(r.leave_pending) + n(r.requests_pending) > 0 ? 'warning' : 'good', route: '/hrms/approvals' },
  ];
  const setup = [
    step('shifts', 'Shifts', 'Working hours and weekly off', n(c.shifts), '/hrms/shifts'),
    step('holidays', 'Holidays', 'Holiday list for the year', n(c.holidays), '/settings/setup-master', { module: 'hrms' }),
    step('employees', 'Employees', 'Add your staff', n(c.employees), '/hrms/employees'),
    step('salary', 'Salary structures', 'Earnings and deductions', n(c.salary_structures), '/hrms/payroll/employee-salary'),
  ];
  return { module: 'HRMS' as const, steps, actions, kpis, setup, hasActivity: employees > 0 };
}
