import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { PERMISSIONS, type PermissionCode } from '@pon/shared';
import { filter } from 'rxjs/operators';

import { PermissionService } from '../../../core/auth/permission.service';

interface NavChild {
  label: string;
  description: string;
  icon: string;
  /** Omitted for screens that are specced but not built yet — rendered disabled. */
  route?: string;
  /** Hidden entirely when the user lacks this. Advertising a screen they cannot open is noise. */
  permission?: PermissionCode;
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
  /** When present the item opens a mega-menu panel instead of navigating directly. */
  groups?: NavGroup[];
}

/**
 * Horizontal primary navigation with mega-menu panels, rendered inside the
 * shell's top bar. Panels only link to routes that actually exist today -
 * modules still to be built stay disabled rather than advertising dead links.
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

  private readonly allNavItems: NavItem[] = [
    {
      label: 'MD 360°',
      icon: 'insights',
      route: '/md-dashboard',
      permission: PERMISSIONS.MD_DASHBOARD_VIEW,
    },
    {
      label: 'Dashboards',
      icon: 'dashboard',
      route: '/dashboard',
      groups: [
        {
          title: 'Overview',
          children: [
            { label: 'Lead Dashboard', description: 'Pipeline value, volume and lead sources', icon: 'insights', route: '/dashboard' },
            { label: 'CRM Dashboard', description: 'Leads, pipeline and conversion', icon: 'contacts', route: '/crm/dashboard' },
            { label: 'Purchase Dashboard', description: 'Spend, orders, returns and payables', icon: 'shopping_cart', route: '/purchase/dashboard', permission: PERMISSIONS.REPORT_VIEW },
            { label: 'Stock Dashboard', description: 'Stock value, low stock and movement', icon: 'warehouse', route: '/inventory/dashboard', permission: PERMISSIONS.STOCK_VIEW },
            { label: 'Marketing Dashboard', description: 'Campaign spend, leads and channel performance', icon: 'campaign', route: '/marketing/dashboard', permission: PERMISSIONS.CAMPAIGN_VIEW },
          ],
        },
        {
          title: 'Go deeper',
          children: [
            { label: 'All Reports', description: '22 purchase and inventory reports', icon: 'summarize', route: '/reports', permission: PERMISSIONS.REPORT_VIEW },
            { label: 'Stock Overview', description: 'On-hand quantity by product and warehouse', icon: 'inventory_2', route: '/inventory/stock', permission: PERMISSIONS.STOCK_VIEW },
            { label: 'Supplier Outstanding', description: 'What is owed, and what is overdue', icon: 'account_balance', route: '/reports/supplier-outstanding', permission: PERMISSIONS.REPORT_VIEW },
          ],
        },
      ],
    },
    {
      label: 'CRM',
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
      label: 'Inventory',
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
            { label: 'Warehouse Dashboard', description: 'Capacity, tasks and activity', icon: 'dashboard', route: '/warehouse/dashboard', permission: PERMISSIONS.REPORT_VIEW },
            { label: 'Putaway Tasks', description: 'Confirm where receipts were placed', icon: 'move_to_inbox', route: '/warehouse/putaway', permission: PERMISSIONS.PUTAWAY_VIEW },
            { label: 'Pick Tasks', description: 'Confirm what was picked for dispatch', icon: 'outbox', route: '/warehouse/picking', permission: PERMISSIONS.PICK_VIEW },
            { label: 'Access Scope', description: 'Which warehouses a user can act on', icon: 'admin_panel_settings', route: '/warehouse/access-scope', permission: PERMISSIONS.WAREHOUSE_ACCESS_MANAGE },
          ],
        },
      ],
    },
    {
      label: 'HRMS',
      icon: 'badge',
      route: '/hrms/employees',
      groups: [
        {
          title: 'People',
          children: [
            { label: 'Employees', description: 'Employee master and 360 profile', icon: 'badge', route: '/hrms/employees', permission: PERMISSIONS.EMPLOYEE_VIEW },
          ],
        },
        {
          title: 'Organization',
          children: [
            { label: 'Branches', description: 'Company branches employees map to', icon: 'apartment', route: '/hrms/organization/branches', permission: PERMISSIONS.ORG_STRUCTURE_MANAGE },
          ],
        },
      ],
    },
    { label: 'Reports', icon: 'insights', route: '/reports', permission: PERMISSIONS.REPORT_VIEW },
    // Notifications lives on the bell icon in the header, so it is not
    // duplicated here. Sales and Production are unbuilt, and greying out two
    // full-width pills to advertise nothing cost the bar ~200px it needed for
    // the modules that do exist — they sit under More until they ship.
    {
      label: 'More',
      icon: 'more_horiz',
      groups: [
        {
          title: 'Also here',
          children: [
            { label: 'Notifications', description: 'Alerts and follow-up reminders', icon: 'notifications', route: '/notifications', permission: PERMISSIONS.NOTIFICATION_VIEW },
            { label: 'Lead Reports', description: 'Export and drill into lead data', icon: 'summarize', route: '/reports/leads', permission: PERMISSIONS.REPORT_VIEW },
          ],
        },
        {
          title: 'Settings',
          children: [
            { label: 'Setup Master', description: 'The configuration center for every module', icon: 'tune', route: '/settings/setup-master', permission: PERMISSIONS.SETUP_MASTER_VIEW },
            { label: 'Users', description: 'Who has access to this tenant', icon: 'group', route: '/settings/users', permission: PERMISSIONS.USER_VIEW },
            { label: 'Roles', description: 'What each role can do', icon: 'badge', route: '/settings/roles', permission: PERMISSIONS.ROLE_VIEW },
            { label: 'Financial Years', description: 'Fiscal periods used across document numbering', icon: 'calendar_month', route: '/settings/financial-years', permission: PERMISSIONS.FINANCIAL_YEAR_VIEW },
            { label: 'Document Numbering', description: 'Prefix, customer code, FY and reset rules', icon: 'tag', route: '/settings/document-numbering', permission: PERMISSIONS.NUMBER_CONFIG_VIEW },
          ],
        },
        {
          title: 'Coming soon',
          children: [
            { label: 'Sales', description: 'Quotations, orders and invoicing', icon: 'point_of_sale' },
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

    return this.allNavItems
      .map((item) => ({
        ...item,
        groups: (item.groups ?? [])
          .map((group) => ({ ...group, children: group.children.filter((c) => visible(c.permission)) }))
          .filter((group) => group.children.length > 0),
      }))
      .filter((item) => visible(item.permission) && (item.groups.length > 0 || !item.groups));
  });

  /** Label of the item whose mega panel is open, or null when all are closed. */
  protected readonly openMenu = signal<string | null>(null);

  /**
   * Closing is deferred slightly so a diagonal sweep toward the panel, or a
   * moment spent over the gap between pill and panel, does not snap it shut.
   * Re-entering within the grace period cancels the pending close.
   */
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private static readonly CLOSE_GRACE_MS = 180;

  constructor() {
    // A mega panel left open across a navigation would cover the page it just
    // navigated to, so close it whenever the route settles.
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.closeMenu());
  }

  protected toggleMenu(label: string): void {
    this.cancelPendingClose();
    this.openMenu.update((current) => (current === label ? null : label));
  }

  protected openMenuFor(label: string): void {
    this.cancelPendingClose();
    this.openMenu.set(label);
  }

  /** Used on mouseleave — gives the pointer a moment to reach the panel. */
  protected scheduleClose(): void {
    this.cancelPendingClose();
    this.closeTimer = setTimeout(() => {
      this.openMenu.set(null);
      this.closeTimer = null;
    }, TopNavComponent.CLOSE_GRACE_MS);
  }

  protected closeMenu(): void {
    this.cancelPendingClose();
    this.openMenu.set(null);
  }

  /** Re-entering the nav cancels a close that was already scheduled. */
  protected cancelClose(): void {
    this.cancelPendingClose();
  }

  private cancelPendingClose(): void {
    if (this.closeTimer !== null) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.closeMenu();
  }
}
