import { Component, ElementRef, HostListener, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { PERMISSIONS, type PermissionCode, type TenantModule } from '@pon/shared';
import { filter } from 'rxjs/operators';

import { ModuleService } from '../../../core/auth/module.service';
import { PermissionService } from '../../../core/auth/permission.service';

interface NavChild {
  label: string;
  description: string;
  icon: string;
  /** Omitted for screens that are specced but not built yet — rendered disabled. */
  route?: string;
  /** Deep-links into a shared screen — e.g. opening Setup Master straight to its HRMS step. */
  queryParams?: Record<string, string>;
  /** Hidden entirely when the user lacks this. Advertising a screen they cannot open is noise. */
  permission?: PermissionCode;
  /** Hidden unless the tenant has this module (any of them, when several). Inherits the item's when omitted. */
  module?: TenantModule | TenantModule[];
}

interface NavGroup {
  title: string;
  children: NavChild[];
}

interface NavItem {
  label: string;
  icon: string;
  route?: string;
  /** Future-phase modules: rendered but not navigable yet. */
  disabled?: boolean;
  /** Hides the whole module when the user lacks this. */
  permission?: PermissionCode;
  /** Hides the whole item unless the super admin enabled this module for the tenant. */
  module?: TenantModule | TenantModule[];
  /** When present the item opens a mega-menu panel instead of navigating directly. */
  groups?: NavGroup[];
}

/**
 * Horizontal primary navigation with mega-menu panels, rendered inside the
 * shell's top bar. Panels only link to routes that actually exist today -
 * modules still to be built stay disabled rather than advertising dead links.
 *
 * Panels open and close on click/tap only — never on hover, mouseenter, or
 * focus, so brushing past the bar cannot pop one open. Clicking an open
 * item's own pill closes it again; clicking a different item swaps straight
 * to that one; clicking anywhere outside the nav closes whatever is open.
 */
@Component({
  selector: 'app-top-nav',
  imports: [RouterLink, RouterLinkActive, MatIconModule, MatTooltipModule],
  templateUrl: './top-nav.component.html',
  styleUrl: './top-nav.component.scss',
})
export class TopNavComponent {
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly modules = inject(ModuleService);

  private readonly allNavItems: NavItem[] = [
    {
      label: 'MD 360°',
      icon: 'insights',
      route: '/md-dashboard',
      permission: PERMISSIONS.MD_DASHBOARD_VIEW,
      module: 'CRM',
    },
    {
      label: 'Dashboards',
      icon: 'dashboard',
      route: '/dashboard',
      groups: [
        {
          title: 'Overview',
          children: [
            { label: 'Lead Dashboard', description: 'Pipeline value, volume and lead sources', icon: 'insights', route: '/dashboard', module: 'CRM' },
            { label: 'CRM Dashboard', description: 'Leads, pipeline and conversion', icon: 'contacts', route: '/crm/dashboard', module: 'CRM' },
            { label: 'Purchase Dashboard', description: 'Spend, orders, returns and payables', icon: 'shopping_cart', route: '/purchase/dashboard', permission: PERMISSIONS.REPORT_VIEW, module: 'PURCHASE' },
            { label: 'Stock Dashboard', description: 'Stock value, low stock and movement', icon: 'warehouse', route: '/inventory/dashboard', permission: PERMISSIONS.STOCK_VIEW, module: 'INVENTORY' },
            { label: 'Marketing Dashboard', description: 'Campaign spend, leads and channel performance', icon: 'campaign', route: '/marketing/dashboard', permission: PERMISSIONS.CAMPAIGN_VIEW, module: 'MARKETING' },
          ],
        },
        {
          title: 'Go deeper',
          children: [
            { label: 'All Reports', description: '22 purchase and inventory reports', icon: 'summarize', route: '/reports', permission: PERMISSIONS.REPORT_VIEW, module: ['PURCHASE', 'INVENTORY', 'SALES'] },
            { label: 'Stock Overview', description: 'On-hand quantity by product and warehouse', icon: 'inventory_2', route: '/inventory/stock', permission: PERMISSIONS.STOCK_VIEW, module: 'INVENTORY' },
            { label: 'Supplier Outstanding', description: 'What is owed, and what is overdue', icon: 'account_balance', route: '/reports/supplier-outstanding', permission: PERMISSIONS.REPORT_VIEW, module: 'PURCHASE' },
          ],
        },
      ],
    },
    {
      label: 'CRM',
      module: 'CRM',
      icon: 'contacts',
      route: '/crm/dashboard',
      groups: [
        // Ordered to follow the sales lifecycle - Overview, then Lead, then the
        // deal it becomes, then the account it lands in - so nothing about one
        // entity is split across two columns.
        {
          title: 'Overview',
          children: [
            { label: 'CRM Dashboard', description: 'Leads, pipeline and conversion at a glance', icon: 'insights', route: '/crm/dashboard' },
            { label: 'Lead Dashboard', description: 'Pipeline value, volume and sources', icon: 'query_stats', route: '/dashboard' },
            { label: 'Lead Reports', description: 'Export and drill into lead data', icon: 'summarize', route: '/reports/leads', permission: PERMISSIONS.REPORT_VIEW },
            { label: 'AI Intelligence', description: 'Predicted conversions, deal risk and what to do next', icon: 'auto_awesome', route: '/ai/dashboard', permission: PERMISSIONS.AI_VIEW },
            { label: 'AI Settings', description: 'Scoring thresholds and model training', icon: 'tune', route: '/ai/settings', permission: PERMISSIONS.AI_VIEW },
          ],
        },
        {
          title: 'Leads',
          children: [
            { label: 'All Leads', description: 'Browse, filter and update every lead', icon: 'list_alt', route: '/leads' },
            { label: 'New Lead', description: 'Capture a lead and assign an owner', icon: 'person_add', route: '/leads/new' },
          ],
        },
        {
          title: 'Deals & Accounts',
          children: [
            { label: 'Sales Pipeline', description: 'Kanban board of every open deal', icon: 'view_kanban', route: '/crm/pipeline', permission: PERMISSIONS.OPPORTUNITY_VIEW },
            { label: 'Opportunities', description: 'Every deal in a filterable table', icon: 'table_rows', route: '/crm/opportunities', permission: PERMISSIONS.OPPORTUNITY_VIEW },
            { label: 'Customers', description: 'Accounts you sell to, with their contacts', icon: 'apartment', route: '/crm/customers', permission: PERMISSIONS.CUSTOMER_VIEW },
            { label: 'Tasks', description: 'Reminders, optionally tied to a lead, deal or account', icon: 'task_alt', route: '/crm/tasks', permission: PERMISSIONS.TASK_VIEW },
            { label: 'Duplicate Check', description: 'Leads and accounts entered twice', icon: 'content_copy', route: '/crm/duplicates' },
          ],
        },
        {
          title: 'CRM Setup',
          children: [
            { label: 'Lead Statuses', description: 'Rename freely; behaviour drives the engine', icon: 'flag', route: '/crm/lead-statuses' },
            { label: 'Lead Stages', description: 'Pipeline stages and win probability', icon: 'linear_scale', route: '/crm/lead-stages' },
            { label: 'Lead Sources', description: 'Where leads come from', icon: 'input', route: '/crm/lead-sources' },
            { label: 'Lead Temperatures', description: 'Hot, warm, cold and anything else', icon: 'thermostat', route: '/crm/lead-temperatures' },
            { label: 'Territories', description: 'Geographic ownership', icon: 'public', route: '/crm/territories' },
            { label: 'Sales Teams', description: 'Groups of salespeople', icon: 'groups', route: '/crm/sales-teams' },
            { label: 'Industries', description: 'Sector classification', icon: 'domain', route: '/crm/industries' },
            { label: 'Customer Types', description: 'Individual, corporate, dealer', icon: 'badge', route: '/crm/customer-types' },
            { label: 'Activity Types', description: 'Call, meeting, demo, site visit', icon: 'event_note', route: '/crm/activity-types' },
            { label: 'Lost Reasons', description: 'Why deals are lost', icon: 'thumb_down', route: '/crm/lost-reasons' },
            { label: 'Product Master', description: 'Products, pricing and their questionnaire', icon: 'inventory_2', route: '/crm/products', permission: PERMISSIONS.PRODUCT_VIEW },
            { label: 'Product Types', description: 'Software, hardware, AMC, training', icon: 'widgets', route: '/crm/product-types', permission: PERMISSIONS.CRM_MASTER_VIEW },
            { label: 'Question Templates', description: 'Requirement questions per product type or product', icon: 'quiz', route: '/crm/question-templates', permission: PERMISSIONS.PRODUCT_QUESTION_TEMPLATE_VIEW },
          ],
        },
      ],
    },
    {
      label: 'Marketing',
      module: 'MARKETING',
      icon: 'campaign',
      route: '/marketing/dashboard',
      groups: [
        {
          title: 'Campaigns',
          children: [
            { label: 'Marketing Dashboard', description: 'Spend, leads and channel performance at a glance', icon: 'insights', route: '/marketing/dashboard', permission: PERMISSIONS.CAMPAIGN_VIEW },
            { label: 'All Campaigns', description: 'Every campaign with its spend and leads', icon: 'campaign', route: '/marketing/campaigns', permission: PERMISSIONS.CAMPAIGN_VIEW },
            { label: 'New Campaign', description: 'Plan a campaign, its budget and audience', icon: 'add_circle', route: '/marketing/campaigns/new', permission: PERMISSIONS.CAMPAIGN_CREATE },
          ],
        },
        {
          title: 'Audience',
          children: [
            { label: 'Segments', description: 'Saved filters you can reuse across campaigns', icon: 'filter_alt', route: '/marketing/segments', permission: PERMISSIONS.SEGMENT_VIEW },
            { label: 'New Segment', description: 'Define an audience and preview who it reaches', icon: 'playlist_add', route: '/marketing/segments/new', permission: PERMISSIONS.SEGMENT_MANAGE },
            { label: 'Opt-out Register', description: 'Everyone who asked not to be contacted', icon: 'block', route: '/marketing/opt-outs', permission: PERMISSIONS.CONSENT_VIEW },
          ],
        },
        {
          title: 'Setup',
          children: [
            { label: 'Campaign Types', description: 'Email, event, telecalling and the rest', icon: 'category', route: '/marketing/campaign-types', permission: PERMISSIONS.CRM_MASTER_VIEW },
            { label: 'Marketing Channels', description: 'How campaigns reach people', icon: 'hub', route: '/marketing/channels', permission: PERMISSIONS.CRM_MASTER_VIEW },
            { label: 'Lead Sources', description: 'What campaign-generated leads are attributed to', icon: 'input', route: '/crm/lead-sources' },
          ],
        },
      ],
    },
    {
      label: 'Purchase',
      module: 'PURCHASE',
      icon: 'shopping_cart',
      route: '/purchase/dashboard',
      groups: [
        {
          title: 'Overview',
          children: [
            { label: 'Purchase Dashboard', description: 'Spend, supplier mix and receipt status', icon: 'dashboard', route: '/purchase/dashboard', permission: PERMISSIONS.REPORT_VIEW },
          ],
        },
        {
          title: 'Masters',
          children: [
            { label: 'Supplier Master', description: 'Vendors you buy from', icon: 'local_shipping', route: '/purchase/suppliers', permission: PERMISSIONS.SUPPLIER_VIEW },
            { label: 'Product Master', description: 'Items, SKUs and stock levels', icon: 'inventory_2', route: '/purchase/products', permission: PERMISSIONS.PRODUCT_VIEW },
            { label: 'Supplier Categories', description: 'Grouping for suppliers', icon: 'category', route: '/purchase/supplier-categories', permission: PERMISSIONS.SUPPLIER_VIEW },
            { label: 'Supplier Types', description: 'Manufacturer, distributor, importer', icon: 'store', route: '/purchase/supplier-types', permission: PERMISSIONS.SUPPLIER_VIEW },
            { label: 'Product Categories', description: 'Category and sub-category tree', icon: 'account_tree', route: '/purchase/product-categories', permission: PERMISSIONS.PRODUCT_VIEW },
            { label: 'Brands', description: 'Manufacturer and house brands', icon: 'sell', route: '/purchase/brands', permission: PERMISSIONS.PRODUCT_VIEW },
            { label: 'Units of Measure', description: 'Stocking, purchase and sales units', icon: 'straighten', route: '/purchase/uoms', permission: PERMISSIONS.PRODUCT_VIEW },
            { label: 'Tax Groups', description: 'Tax rates applied to lines', icon: 'percent', route: '/purchase/tax-groups', permission: PERMISSIONS.PRODUCT_VIEW },
            { label: 'Currencies & Rates', description: 'Base currency and rate history', icon: 'currency_exchange', route: '/purchase/currencies', permission: PERMISSIONS.CURRENCY_VIEW },
            { label: 'Payment Terms', description: 'Credit days driving invoice due dates', icon: 'schedule', route: '/purchase/payment-terms', permission: PERMISSIONS.PAYMENT_TERM_VIEW },
          ],
        },
        {
          title: 'Transactions',
          children: [
            { label: 'Purchase Order', description: 'Raise, approve and track orders', icon: 'receipt_long', route: '/purchase/orders', permission: PERMISSIONS.PO_VIEW },
            { label: 'Goods Receipt Note', description: 'Receive goods and move stock', icon: 'inventory', route: '/purchase/grns', permission: PERMISSIONS.GRN_VIEW },
            { label: 'Purchase Invoice', description: 'Supplier bills, payments and outstanding', icon: 'receipt', route: '/purchase/invoices', permission: PERMISSIONS.INVOICE_VIEW },
            { label: 'Purchase Requisition', description: 'Internal request to buy', icon: 'assignment', route: '/purchase/requisitions', permission: PERMISSIONS.PR_VIEW },
            { label: 'RFQ', description: 'Ask several suppliers to quote', icon: 'request_quote', route: '/purchase/rfqs', permission: PERMISSIONS.RFQ_VIEW },
            { label: 'Supplier Quotations', description: 'Record and compare quoted prices', icon: 'price_check', route: '/purchase/quotations', permission: PERMISSIONS.QUOTATION_VIEW },
            { label: 'Purchase Return', description: 'Send goods back to a supplier', icon: 'assignment_return', route: '/purchase/returns', permission: PERMISSIONS.PURCHASE_RETURN_VIEW },
          ],
        },
      ],
    },
    {
      label: 'Sales',
      module: 'SALES',
      icon: 'point_of_sale',
      route: '/sales/dashboard',
      groups: [
        {
          title: 'Overview',
          children: [
            { label: 'Sales Dashboard', description: 'Quotations, orders and fulfillment at a glance', icon: 'dashboard', route: '/sales/dashboard', permission: PERMISSIONS.SO_VIEW },
            { label: 'Negotiation Dashboard', description: 'Where price is being conceded, and to whom', icon: 'handshake', route: '/sales/negotiations/dashboard', permission: PERMISSIONS.NEGOTIATION_VIEW },
          ],
        },
        {
          title: 'Quotations',
          children: [
            { label: 'All Quotations', description: 'Raise, send and track quotations', icon: 'request_quote', route: '/sales/quotations', permission: PERMISSIONS.SQ_VIEW },
            { label: 'New Quotation', description: 'Quote a customer', icon: 'add_circle', route: '/sales/quotations/new', permission: PERMISSIONS.SQ_CREATE },
          ],
        },
        {
          title: 'Orders',
          children: [
            { label: 'All Orders', description: 'Confirm, approve and fulfill orders', icon: 'point_of_sale', route: '/sales/orders', permission: PERMISSIONS.SO_VIEW },
            { label: 'New Order', description: 'Raise a sale order directly', icon: 'add_circle', route: '/sales/orders/new', permission: PERMISSIONS.SO_CREATE },
          ],
        },
        {
          title: 'Deliveries',
          children: [
            { label: 'All Deliveries', description: 'Shipments against sale orders', icon: 'local_shipping', route: '/sales/deliveries', permission: PERMISSIONS.DELIVERY_VIEW },
            { label: 'New Delivery', description: 'Ship against a confirmed order', icon: 'add_circle', route: '/sales/deliveries/new', permission: PERMISSIONS.DELIVERY_CREATE },
          ],
        },
        {
          title: 'Invoices',
          children: [
            { label: 'All Invoices', description: 'Customer bills, payments and outstanding', icon: 'receipt', route: '/sales/invoices', permission: PERMISSIONS.SI_VIEW },
            { label: 'New Invoice', description: 'Bill a posted delivery', icon: 'add_circle', route: '/sales/invoices/new', permission: PERMISSIONS.SI_CREATE },
          ],
        },
        {
          title: 'Customers',
          children: [
            { label: 'Customers', description: 'Accounts you sell to, with their contacts', icon: 'apartment', route: '/crm/customers', permission: PERMISSIONS.CUSTOMER_VIEW },
            { label: 'New Customer', description: 'Add a customer to sell to', icon: 'person_add', route: '/crm/customers/new', permission: PERMISSIONS.CUSTOMER_CREATE },
          ],
        },
        {
          title: 'Pricing',
          children: [
            { label: 'Price Lists', description: 'Named rate sets applied to groups of customers', icon: 'sell', route: '/sales/price-lists', permission: PERMISSIONS.PRICE_LIST_VIEW },
            { label: 'Customer Prices', description: 'Rates agreed with one customer, overriding their list', icon: 'handshake', route: '/sales/customer-prices', permission: PERMISSIONS.CUSTOMER_PRICE_VIEW },
          ],
        },
      ],
    },
    {
      label: 'Inventory',
      module: 'INVENTORY',
      icon: 'warehouse',
      route: '/inventory/dashboard',
      groups: [
        {
          title: 'Stock',
          children: [
            { label: 'Stock Dashboard', description: 'Value, movement and reorder worklist', icon: 'dashboard', route: '/inventory/dashboard', permission: PERMISSIONS.STOCK_VIEW },
            { label: 'Stock Overview', description: 'Quantity on hand and value', icon: 'inventory_2', route: '/inventory/stock', permission: PERMISSIONS.STOCK_VIEW },
            { label: 'Stock Ledger', description: 'Every movement, append-only', icon: 'list_alt', route: '/inventory/ledger', permission: PERMISSIONS.STOCK_VIEW },
            { label: 'Stock Adjustment', description: 'Correct counts with an audit trail', icon: 'tune', route: '/inventory/adjustments', permission: PERMISSIONS.STOCK_ADJUST },
            { label: 'Stock Transfer', description: 'Move stock between warehouses', icon: 'swap_horiz', route: '/inventory/transfers', permission: PERMISSIONS.STOCK_TRANSFER },
            { label: 'Physical Stock Count', description: 'Count the shelf against a frozen sheet', icon: 'fact_check', route: '/inventory/stock-counts', permission: PERMISSIONS.STOCK_COUNT_VIEW },
          ],
        },
        {
          title: 'Setup',
          children: [
            { label: 'Warehouse Master', description: 'Locations that hold stock', icon: 'warehouse', route: '/purchase/warehouses', permission: PERMISSIONS.WAREHOUSE_VIEW },
            { label: 'Zones, Racks & Bins', description: 'Sub-locations within a warehouse', icon: 'grid_view', route: '/inventory/locations', permission: PERMISSIONS.LOCATION_VIEW },
            { label: 'Opening Stock', description: 'Seed balances for a new year', icon: 'first_page', route: '/inventory/opening-stock', permission: PERMISSIONS.OPENING_STOCK_MANAGE },
            { label: 'Batch Stock', description: 'Lots on hand, with expiry', icon: 'qr_code_2', route: '/reports/batch-stock', permission: PERMISSIONS.REPORT_VIEW },
            { label: 'Serial Numbers', description: 'Every serialised unit and its status', icon: 'tag', route: '/reports/serial-number-stock', permission: PERMISSIONS.REPORT_VIEW },
            { label: 'Expiring Stock', description: 'Lots approaching their expiry date', icon: 'event_busy', route: '/reports/expiry-stock', permission: PERMISSIONS.REPORT_VIEW },
          ],
        },
        {
          title: 'Warehouse Operations',
          children: [
            { label: 'Warehouse Dashboard', description: 'Capacity, tasks and activity', icon: 'dashboard', route: '/warehouse/dashboard', permission: PERMISSIONS.REPORT_VIEW, module: 'WAREHOUSE' },
            { label: 'Putaway Tasks', description: 'Confirm where receipts were placed', icon: 'move_to_inbox', route: '/warehouse/putaway', permission: PERMISSIONS.PUTAWAY_VIEW, module: 'WAREHOUSE' },
            { label: 'Pick Tasks', description: 'Confirm what was picked for dispatch', icon: 'outbox', route: '/warehouse/picking', permission: PERMISSIONS.PICK_VIEW, module: 'WAREHOUSE' },
            { label: 'Access Scope', description: 'Which warehouses a user can act on', icon: 'admin_panel_settings', route: '/warehouse/access-scope', permission: PERMISSIONS.WAREHOUSE_ACCESS_MANAGE, module: 'WAREHOUSE' },
          ],
        },
      ],
    },
    {
      label: 'HRMS',
      module: ['HRMS', 'PAYROLL'],
      icon: 'badge',
      route: '/hrms/dashboard',
      groups: [
        {
          title: 'Overview',
          children: [
            { label: 'HR Dashboard', description: 'Headcount, attendance and pending approvals', icon: 'insights', route: '/hrms/dashboard', permission: PERMISSIONS.HR_DASHBOARD_VIEW },
            { label: 'Approval Center', description: 'Leave, OD, overtime and payroll awaiting you', icon: 'fact_check', route: '/hrms/approvals', permission: PERMISSIONS.LEAVE_APPROVE },
          ],
        },
        {
          title: 'People',
          children: [
            { label: 'Employees', description: 'Employee master and 360 profile', icon: 'badge', route: '/hrms/employees', permission: PERMISSIONS.EMPLOYEE_VIEW },
            { label: 'Employee Movement', description: 'Promotions, transfers and grade changes', icon: 'swap_horiz', route: '/hrms/movements', permission: PERMISSIONS.EMPLOYEE_MOVEMENT_MANAGE },
            { label: 'Exit Management', description: 'Resignation, clearance and settlement', icon: 'logout', route: '/hrms/exits', permission: PERMISSIONS.EXIT_MANAGE },
          ],
        },
        {
          title: 'Attendance',
          children: [
            { label: 'Daily Attendance', description: 'In/out, worked hours and status by day', icon: 'schedule', route: '/hrms/attendance', permission: PERMISSIONS.ATTENDANCE_VIEW },
            { label: 'Shift & Roster', description: 'Shift timings, grace periods and weekly offs', icon: 'calendar_view_week', route: '/hrms/shifts', permission: PERMISSIONS.SHIFT_VIEW },
            { label: 'OD / On Duty', description: 'Official work away from the office', icon: 'directions_car', route: '/hrms/requests', permission: PERMISSIONS.OD_VIEW },
            { label: 'Permission', description: 'Short-duration time off within a shift', icon: 'timer', route: '/hrms/requests', permission: PERMISSIONS.PERMISSION_VIEW },
            { label: 'Overtime', description: 'Extra hours worked and their rate', icon: 'more_time', route: '/hrms/requests', permission: PERMISSIONS.OVERTIME_VIEW },
            { label: 'Holidays', description: 'The holiday calendar payroll works from', icon: 'event', route: '/settings/setup-master', queryParams: { module: 'hrms' }, permission: PERMISSIONS.ATTENDANCE_VIEW },
          ],
        },
        {
          title: 'Leave',
          children: [
            { label: 'Leave Requests', description: 'Apply, track and approve leave', icon: 'event_busy', route: '/hrms/leave', permission: PERMISSIONS.LEAVE_VIEW },
            { label: 'Leave Balance', description: 'Entitlement, taken and remaining', icon: 'account_balance_wallet', route: '/hrms/leave', permission: PERMISSIONS.LEAVE_VIEW },
            { label: 'Leave Policies', description: 'Types, accrual, carry-forward and rules', icon: 'policy', route: '/hrms/leave', permission: PERMISSIONS.LEAVE_POLICY_MANAGE },
          ],
        },
        {
          title: 'Payroll',
          children: [
            { label: 'Payroll Dashboard', description: 'Gross, net, deductions and contributions', icon: 'payments', route: '/hrms/payroll/dashboard', permission: PERMISSIONS.PAYROLL_VIEW },
            { label: 'Employee Salary Configuration', description: 'What each employee is paid, effective-dated', icon: 'request_quote', route: '/hrms/payroll/employee-salary', permission: PERMISSIONS.SALARY_VIEW },
            { label: 'Payroll Process', description: 'Calculate, validate, approve and lock a month', icon: 'settings_suggest', route: '/hrms/payroll', permission: PERMISSIONS.PAYROLL_VIEW },
            { label: 'Payslips', description: 'Issued payslips and their line-by-line breakdown', icon: 'receipt_long', route: '/hrms/payroll', permission: PERMISSIONS.PAYSLIP_VIEW },
            { label: 'Loans & Advances', description: 'Principal, EMI and outstanding balance', icon: 'savings', route: '/hrms/loans', permission: PERMISSIONS.LOAN_VIEW },
            { label: 'Reimbursements', description: 'Expense claims paid through payroll', icon: 'receipt', route: '/hrms/loans', permission: PERMISSIONS.REIMBURSEMENT_VIEW },
            { label: 'Full & Final', description: 'What is owed when somebody leaves', icon: 'exit_to_app', route: '/hrms/exits', permission: PERMISSIONS.FNF_PROCESS },
          ],
        },
        {
          title: 'Compliance & Setup',
          children: [
            { label: 'Statutory Configuration', description: 'PF, ESI, PT, TDS rules and applicable forms, with effective dates', icon: 'gavel', route: '/hrms/payroll/setup', permission: PERMISSIONS.STATUTORY_VIEW },
            { label: 'Statutory Reports', description: 'Only the forms and registers configured as applicable to you', icon: 'fact_check', route: '/hrms/reports/statutory', permission: PERMISSIONS.HR_REPORT_VIEW },
            { label: 'Salary Components', description: 'Earnings and deductions available to structures', icon: 'tune', route: '/settings/setup-master', queryParams: { module: 'hrms' }, permission: PERMISSIONS.SALARY_VIEW },
            { label: 'Branches', description: 'Company branches employees map to', icon: 'apartment', route: '/hrms/organization/branches', permission: PERMISSIONS.ORG_STRUCTURE_MANAGE },
            { label: 'HR Reports', description: 'Employee, attendance, leave and payroll reports', icon: 'summarize', route: '/reports', permission: PERMISSIONS.HR_REPORT_VIEW },
          ],
        },
        {
          title: 'Self Service',
          children: [
            { label: 'My Profile', description: 'Your own employee record', icon: 'person', route: '/hrms/me', permission: PERMISSIONS.HR_SELF_SERVICE },
            { label: 'My Attendance', description: 'Your days, hours and corrections', icon: 'event_available', route: '/hrms/me', permission: PERMISSIONS.HR_SELF_SERVICE },
            { label: 'My Payslips', description: 'Download any payslip issued to you', icon: 'description', route: '/hrms/me', permission: PERMISSIONS.HR_SELF_SERVICE },
          ],
        },
      ],
    },
    {
      label: 'Accounts',
      icon: 'account_balance',
      route: '/accounts',
      module: 'ACCOUNTS',
      groups: [
        {
          title: 'Entries',
          children: [
            { label: 'Accounts Home', description: 'Cash, bank and this month at a glance', icon: 'dashboard', route: '/accounts', permission: PERMISSIONS.ACCOUNTS_VIEW },
            { label: 'Expenses', description: 'EB, rent, salary, tea, diesel...', icon: 'receipt_long', route: '/accounts/expenses', permission: PERMISSIONS.ACCOUNTS_VIEW },
            { label: 'New Expense', description: 'Record a paid or unpaid expense', icon: 'add_circle', route: '/accounts/expenses/new', permission: PERMISSIONS.EXPENSE_CREATE },
            { label: 'Payment', description: 'Pay suppliers, advances, several bills at once', icon: 'north_east', route: '/accounts/vouchers/new/payment', permission: PERMISSIONS.VOUCHER_CREATE },
            { label: 'Receipt', description: 'Money received from customers and others', icon: 'south_west', route: '/accounts/vouchers/new/receipt', permission: PERMISSIONS.VOUCHER_CREATE },
            { label: 'Contra / Journal / Notes', description: 'Cash-bank transfer, adjustments, debit & credit notes', icon: 'swap_horiz', route: '/accounts/vouchers/new/journal', permission: PERMISSIONS.VOUCHER_CREATE },
            { label: 'Bank Reconciliation', description: 'Match the books with the bank statement', icon: 'fact_check', route: '/accounts/bank-reco', permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
            { label: 'Unposted Documents', description: 'Purchase/Sales entries not in the books yet', icon: 'sync_problem', route: '/accounts/unposted', permission: PERMISSIONS.ACCOUNTS_VIEW },
          ],
        },
        {
          title: 'Reports',
          children: [
            { label: 'Day Book', description: 'Every voucher, by date', icon: 'menu_book', route: '/accounts/day-book', permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
            { label: 'Ledger', description: 'Statement of any account', icon: 'list_alt', route: '/accounts/reports/ledger', permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
            { label: 'Cash / Bank Book', description: 'Money in and out', icon: 'account_balance_wallet', route: '/accounts/reports/cash-bank', permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
            { label: 'Trial Balance', description: 'All balances, debit equals credit', icon: 'balance', route: '/accounts/reports/trial-balance', permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
            { label: 'Profit & Loss', description: 'Gross and net profit', icon: 'insights', route: '/accounts/reports/profit-loss', permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
            { label: 'Balance Sheet', description: 'Assets against capital & liabilities', icon: 'account_balance', route: '/accounts/reports/balance-sheet', permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
            { label: 'Outstanding', description: 'Receivables & payables, bill-wise, aged', icon: 'pending_actions', route: '/accounts/reports/outstanding', permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
            { label: 'GST Summary', description: 'Output vs input GST for the month', icon: 'percent', route: '/accounts/reports/gst', permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
            { label: 'TDS', description: 'Deducted, deposited and pending TDS', icon: 'request_quote', route: '/accounts/reports/tds', permission: PERMISSIONS.ACCOUNTS_REPORT_VIEW },
          ],
        },
        {
          title: 'Setup',
          children: [
            { label: 'Ledgers', description: 'Banks, parties and expense heads', icon: 'account_tree', route: '/accounts/ledgers', permission: PERMISSIONS.ACCOUNTS_VIEW },
            { label: 'Account Groups', description: 'Tally-style group tree', icon: 'lan', route: '/accounts/groups', permission: PERMISSIONS.ACCOUNTS_VIEW },
            { label: 'Opening Balances', description: 'Starting figures for the books', icon: 'first_page', route: '/accounts/opening-balances', permission: PERMISSIONS.ACCOUNTS_VIEW },
            { label: 'Accounts Settings', description: 'Books start date, default bank', icon: 'tune', route: '/accounts/settings', permission: PERMISSIONS.ACCOUNTS_VIEW },
          ],
        },
      ],
    },
    { label: 'Reports', icon: 'insights', route: '/reports', permission: PERMISSIONS.REPORT_VIEW, module: ['CRM', 'PURCHASE', 'INVENTORY', 'SALES', 'HRMS', 'PAYROLL'] },
    // Notifications lives on the bell icon in the header, so it is not
    // duplicated here. Production is unbuilt, and greying out a full-width
    // pill to advertise nothing cost the bar ~200px it needed for the
    // modules that do exist — it sits under More until it ships.
    {
      label: 'More',
      icon: 'more_horiz',
      groups: [
        {
          title: 'Also here',
          children: [
            { label: 'Notifications', description: 'Alerts and follow-up reminders', icon: 'notifications', route: '/notifications', permission: PERMISSIONS.NOTIFICATION_VIEW },
            { label: 'Lead Reports', description: 'Export and drill into lead data', icon: 'summarize', route: '/reports/leads', permission: PERMISSIONS.REPORT_VIEW, module: 'CRM' },
          ],
        },
        {
          title: 'Settings',
          children: [
            { label: 'Setup Master', description: 'The configuration center for every module', icon: 'tune', route: '/settings/setup-master', permission: PERMISSIONS.SETUP_MASTER_VIEW, module: 'SETTINGS' },
            { label: 'Users', description: 'Who has access to this tenant', icon: 'group', route: '/settings/users', permission: PERMISSIONS.USER_VIEW, module: 'SETTINGS' },
            { label: 'Roles', description: 'What each role can do', icon: 'badge', route: '/settings/roles', permission: PERMISSIONS.ROLE_VIEW, module: 'SETTINGS' },
            { label: 'Financial Years', description: 'Fiscal periods used across document numbering', icon: 'calendar_month', route: '/settings/financial-years', permission: PERMISSIONS.FINANCIAL_YEAR_VIEW, module: 'SETTINGS' },
            { label: 'Document Numbering', description: 'Prefix, customer code, FY and reset rules', icon: 'tag', route: '/settings/document-numbering', permission: PERMISSIONS.NUMBER_CONFIG_VIEW, module: 'SETTINGS' },
            { label: 'Terms & Conditions', description: 'Reusable clause and special-term sets for printed documents', icon: 'gavel', route: '/settings/terms-conditions', permission: PERMISSIONS.TERMS_SET_VIEW, module: 'SETTINGS' },
            { label: 'Template Configuration', description: 'Design the printed layout of quotations, orders and invoices', icon: 'design_services', route: '/settings/document-templates', permission: PERMISSIONS.DOC_TEMPLATE_VIEW, module: 'SETTINGS' },
          ],
        },
        {
          title: 'Coming soon',
          children: [
            { label: 'Production', description: 'Work orders and shop-floor tracking', icon: 'precision_manufacturing' },
          ],
        },
      ],
    },
  ];

  /**
   * The nav as this user should see it.
   *
   * Children they cannot open are dropped, then any group left empty, then any
   * top-level item left with nothing under it. Advertising a screen that will
   * bounce them at the guard is worse than not showing it — but this is
   * presentation only, and the routes and the API both check again.
   *
   * Items without a `permission` are always shown; that is how the entries
   * built before this layer existed keep working.
   */
  protected readonly navItems = computed<NavItem[]>(() => {
    const visible = (permission?: PermissionCode) => !permission || this.permissions.has(permission);
    const enabled = (module?: TenantModule | TenantModule[]) => !module || this.modules.has(module);

    return this.allNavItems
      .filter((item) => enabled(item.module))
      .map((item) => ({
        ...item,
        // Plain link items (no mega panel) keep `groups` undefined, so the
        // template renders them as links and the filter below keeps them.
        groups: item.groups
          ?.map((group) => ({ ...group, children: group.children.filter((c) => visible(c.permission) && enabled(c.module)) }))
          .filter((group) => group.children.length > 0),
      }))
      .filter((item) => visible(item.permission) && (!item.groups || item.groups.length > 0));
  });

  /** Label of the item whose mega panel is open, or null when all are closed. */
  protected readonly openMenu = signal<string | null>(null);

  private readonly elementRef = inject(ElementRef);

  constructor() {
    // A mega panel left open across a navigation would cover the page it just
    // navigated to, so close it whenever the route settles.
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.closeMenu();
        this.closeDrawer();
      });
  }

  // ---------------------------------------------------------------- drawer
  /**
   * Below `lg` the pill row is replaced by a drawer (spec §17).
   *
   * The horizontally scrolling row technically fitted, but with the scrollbar
   * hidden there was nothing to say more modules existed, and the mega panels
   * are shaped for a desktop pointer. The drawer reuses the same nav tree.
   */
  protected readonly drawerOpen = signal(false);
  /** Which module's links are expanded in the drawer; one at a time keeps it scannable. */
  protected readonly drawerSection = signal<string | null>(null);

  protected toggleDrawer(): void {
    this.drawerOpen.update((open) => !open);
    if (!this.drawerOpen()) this.drawerSection.set(null);
  }

  protected closeDrawer(): void {
    this.drawerOpen.set(false);
    this.drawerSection.set(null);
  }

  protected toggleDrawerSection(label: string): void {
    this.drawerSection.update((current) => (current === label ? null : label));
  }

  /** Click/tap only: opens the panel if closed, closes it if the same item is clicked again. */
  protected toggleMenu(label: string): void {
    this.openMenu.update((current) => (current === label ? null : label));
  }

  /**
   * A grouped item's pill is a plain toggle button now, not a routed link —
   * it still shows the same "you're in this module" highlight a routed pill
   * would via `routerLinkActive`, matching that directive's own default
   * (non-exact, prefix) match so the highlight behaves identically to before.
   */
  protected isModuleActive(item: NavItem): boolean {
    if (!item.route) return false;
    const url = this.router.url.split('?')[0].split('#')[0];
    return url === item.route || url.startsWith(`${item.route}/`);
  }

  protected closeMenu(): void {
    this.openMenu.set(null);
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.closeMenu();
    this.closeDrawer();
  }

  /** Click/tap outside the nav (pill or panel) closes whatever is open — the only other way the menu closes besides Escape or picking a link. */
  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    if (this.openMenu() !== null && !this.elementRef.nativeElement.contains(event.target)) this.closeMenu();
  }
}
