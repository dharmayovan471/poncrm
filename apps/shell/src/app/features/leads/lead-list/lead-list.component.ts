import { DatePipe } from '@angular/common';
import { CdkDrag, CdkDragDrop, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { Component, DestroyRef, HostListener, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { ActivatedRoute, Router } from '@angular/router';
import { forkJoin, Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import {
  DataTableComponent,
  type DataTableColumn,
  type DataTablePageEvent,
  type DataTableSortEvent,
} from '../../../shared/components/data-table/data-table.component';
import { DataTableCellDirective } from '../../../shared/components/data-table/data-table-cell.directive';
import { CrmMasterService } from '../../crm/services/crm-master.service';
import type { CrmMasterRow } from '../../crm/models/crm-master.models';
import type { Customer, CustomerDivision } from '../../crm/models/customer.models';
import { CustomerDivisionService, CustomerService } from '../../crm/services/customer.service';
import { OpportunityService } from '../../crm/services/opportunity.service';
import { DashboardService } from '../../dashboard/dashboard.service';
import type { Product } from '../../purchase/models/purchase.models';
import { ProductService } from '../../purchase/services/purchase.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { promptDialog } from '../../../shared/components/prompt-dialog/prompt-dialog.component';
import { AuthService } from '../../../core/auth/auth.service';
import { PermissionService } from '../../../core/auth/permission.service';
import { AiScoreCellComponent } from '../../ai/shared/ai-score-cell.component';
import { AiService } from '../../ai/services/ai.service';
import type { AiPrediction } from '../../ai/models/ai.models';
import { PERMISSIONS, LEAD_PRIORITIES, type LeadPriority } from '@pon/shared';
import type { TenantUserListItem } from '../../settings/models/tenant-user.models';
import { TenantUserService } from '../../settings/services/tenant-user.service';
import type { Lead, LeadDashboardSummary } from '../models/lead.models';
import type { LeadListFilters } from '../services/lead.service';
import { LeadService } from '../services/lead.service';

type KpiKey = 'total' | 'new' | 'hot' | 'warm' | 'cold' | 'followUpsToday' | 'overdue' | 'converted' | 'lost';
const KPI_KEYS: KpiKey[] = ['total', 'new', 'hot', 'warm', 'cold', 'followUpsToday', 'overdue', 'converted', 'lost'];

/** The 9 built-in "Lead Views" the spec asks for — fixed, system-defined, not a persisted/user-authored Saved Views subsystem (none exists anywhere in this app). Each just drives the same filter signals the manual filter bar already does. */
type QuickView = 'all' | 'mine' | 'new' | 'hot' | 'qualified' | 'followUpToday' | 'overdue' | 'converted' | 'lost';
const QUICK_VIEWS: Array<{ key: QuickView; label: string; icon: string }> = [
  { key: 'all', label: 'All Leads', icon: 'list_alt' },
  { key: 'mine', label: 'My Leads', icon: 'person' },
  { key: 'new', label: 'New Leads', icon: 'fiber_new' },
  { key: 'hot', label: 'Hot Leads', icon: 'local_fire_department' },
  { key: 'qualified', label: 'Qualified', icon: 'task_alt' },
  { key: 'followUpToday', label: 'Follow-up Today', icon: 'event_available' },
  { key: 'overdue', label: 'Overdue', icon: 'schedule' },
  { key: 'converted', label: 'Converted', icon: 'emoji_events' },
  { key: 'lost', label: 'Lost', icon: 'person_off' },
];

interface FilterChip {
  key: 'leadStatusId' | 'leadTemperatureId' | 'priority' | 'leadSourceId' | 'industryId' | 'productId' | 'assignedTo' | 'customerId' | 'divisionId';
  label: string;
}

const PRIORITY_LABELS: Record<LeadPriority, string> = { HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };

/** Lead list: KPI summary, chip-based filters, sortable/paginated table (cards on mobile), quick actions, bulk delete, export. */
@Component({
  selector: 'app-lead-list',
  imports: [
    FormsModule,
    DatePipe,
    CdkDropList,
    CdkDrag,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    DataTableComponent,
    DataTableCellDirective,
    BreadcrumbComponent,
    AiScoreCellComponent,
  ],
  templateUrl: './lead-list.component.html',
  styleUrl: './lead-list.component.scss',
})
export class LeadListComponent {
  private readonly leadService = inject(LeadService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  private readonly masterService = inject(CrmMasterService);
  private readonly dashboardService = inject(DashboardService);
  private readonly productService = inject(ProductService);
  private readonly customerService = inject(CustomerService);
  private readonly divisionService = inject(CustomerDivisionService);
  private readonly userService = inject(TenantUserService);
  private readonly opportunityService = inject(OpportunityService);
  private readonly auth = inject(AuthService);
  protected readonly permissions = inject(PermissionService);
  private readonly aiService = inject(AiService);
  protected readonly P = PERMISSIONS;

  protected readonly quickViews = QUICK_VIEWS;
  protected readonly priorities = LEAD_PRIORITIES;
  protected readonly priorityLabel = (p: LeadPriority) => PRIORITY_LABELS[p];
  protected readonly owners = signal<TenantUserListItem[]>([]);

  // Filter options come from the tenant's masters, so a renamed or added
  // status is filterable the moment it exists.
  protected readonly leadStatuses = signal<CrmMasterRow[]>([]);
  protected readonly leadTemperatures = signal<CrmMasterRow[]>([]);
  protected readonly leadSources = signal<CrmMasterRow[]>([]);
  protected readonly industries = signal<CrmMasterRow[]>([]);
  protected readonly products = signal<Product[]>([]);
  protected readonly customers = signal<Customer[]>([]);
  /** Divisions for whichever customer filter is currently selected. */
  protected readonly divisionsForFilter = signal<CustomerDivision[]>([]);

  protected readonly summary = signal<LeadDashboardSummary | null>(null);

  protected readonly searchTerm = signal('');
  protected readonly leadStatusId = signal('');
  protected readonly leadTemperatureId = signal('');
  protected readonly priority = signal<LeadPriority | ''>('');
  protected readonly leadSourceId = signal('');
  protected readonly industryId = signal('');
  protected readonly productId = signal('');
  protected readonly customerId = signal('');
  protected readonly divisionId = signal('');
  protected readonly assignedTo = signal('');
  protected readonly lostOnly = signal(false);
  protected readonly behaviourFilter = signal<'OPEN' | 'QUALIFIED' | 'CONVERTED' | 'LOST' | 'UNQUALIFIED' | ''>('');
  protected readonly followUpFilter = signal<'today' | 'overdue' | ''>('');
  protected readonly activeQuickView = signal<QuickView>('all');

  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);

  /** Active rows only: a retired status should not be offered as a filter. */
  private loadMasters(): void {
    const active = { pageSize: 200, isActive: true, sortBy: 'sortOrder' as const, sortDir: 'asc' as const };
    this.masterService.list('lead-statuses', active).subscribe({
      next: (res) => { if (res.success) this.leadStatuses.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('lead-temperatures', active).subscribe({
      next: (res) => { if (res.success) this.leadTemperatures.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('lead-sources', active).subscribe({
      next: (res) => { if (res.success) this.leadSources.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('industries', active).subscribe({
      next: (res) => { if (res.success) this.industries.set(res.data.items); },
      error: () => undefined,
    });
    this.productService.list({ pageSize: 200, isActive: true, crmOnly: true }).subscribe({
      next: (res) => { if (res.success) this.products.set(res.data.items); },
      error: () => undefined,
    });
    this.customerService.list({ pageSize: 200 }).subscribe({
      next: (res) => { if (res.success) this.customers.set(res.data.items); },
      error: () => undefined,
    });
    if (this.permissions.has(PERMISSIONS.USER_VIEW)) {
      this.userService.list({ pageSize: 200, isActive: true }).subscribe({
        next: (res) => { if (res.success) this.owners.set(res.data.items); },
        error: () => undefined,
      });
    }
  }

  /** Cascading filter: picking a customer loads its divisions and clears whatever division filter was set. */
  protected onCustomerFilterChanged(): void {
    this.divisionId.set('');
    const customerId = this.customerId();
    if (!customerId) {
      this.divisionsForFilter.set([]);
    } else {
      this.divisionService.list({ customerId, isActive: true, pageSize: 200 }).subscribe({
        next: (res) => { if (res.success) this.divisionsForFilter.set(res.data.items); },
        error: () => undefined,
      });
    }
    this.onFilterChange();
  }

  private loadSummary(): void {
    this.dashboardService.summary().subscribe({
      next: (res) => { if (res.success) this.summary.set(res.data); },
      error: () => undefined,
    });
  }

  protected readonly rows = signal<Lead[]>([]);
  protected readonly total = signal(0);

  protected readonly selectedRows = signal<Lead[]>([]);
  protected readonly bulkDeleting = signal(false);

  /** The reorderable/hideable "data" columns — order here is the "Reset Columns" order. `quickActions`/`actions` are structural, always shown, always last (excluded from the Columns panel). */
  protected static readonly DEFAULT_COLUMNS: DataTableColumn[] = [
    { key: 'leadName', label: 'Lead' },
    { key: 'customer', label: 'Customer' },
    { key: 'division', label: 'Division' },
    { key: 'contact', label: 'Contact' },
    { key: 'owner', label: 'Owner' },
    { key: 'sourceName', label: 'Source' },
    { key: 'status', label: 'Status', sortable: true },
    { key: 'priority', label: 'Priority' },
    { key: 'temperature', label: 'Temperature', sortable: true },
    { key: 'expectedValue', label: 'Value' },
    { key: 'nextFollowUp', label: 'Next Follow-up' },
    { key: 'createdAt', label: 'Created', sortable: true },
    { key: 'aiScore', label: 'AI Score' },
  ];
  private static readonly ACTION_COLUMNS: DataTableColumn[] = [
    { key: 'quickActions', label: '' },
    { key: 'actions', label: '' },
  ];
  /** Columns a viewer has hidden/reordered — persisted per-browser, matching the localStorage pattern the Create wizard's own draft-autosave already uses (no backend "user preference" storage exists anywhere in this app). */
  private static readonly COLUMN_PREFS_KEY = 'pon.leads.list.columns.v1';
  protected readonly hiddenColumnKeys = signal<Set<string>>(new Set());
  protected readonly columnOrder = signal<string[]>(LeadListComponent.DEFAULT_COLUMNS.map((c) => c.key));
  protected readonly showColumnsPanel = signal(false);
  protected readonly showAdvancedFilters = signal(false);

  protected readonly canViewAi = computed(() => this.permissions.has(PERMISSIONS.AI_VIEW));

  protected readonly columns = computed<DataTableColumn[]>(() => {
    const byKey = new Map(LeadListComponent.DEFAULT_COLUMNS.map((c) => [c.key, c]));
    const hidden = this.hiddenColumnKeys();
    const canViewAi = this.canViewAi();
    const data = this.columnOrder()
      .map((key) => byKey.get(key))
      // The AI column is dropped entirely without permission, rather than left
      // in the Columns panel as an option that renders nothing.
      .filter((c): c is DataTableColumn => !!c && !hidden.has(c.key) && (canViewAi || c.key !== 'aiScore'));
    return [...data, ...LeadListComponent.ACTION_COLUMNS];
  });

  /** Predictions for the rows currently on screen, keyed by lead id. */
  protected readonly predictions = signal<Record<string, AiPrediction>>({});

  protected predictionFor(leadId: string): AiPrediction | undefined {
    return this.predictions()[leadId];
  }

  /**
   * Fetched after the rows land, in a separate request that is allowed to fail.
   * Scoring must never delay or break the lead list itself (§40).
   */
  private loadPredictions(rows: Lead[]): void {
    this.predictions.set({});
    if (!this.canViewAi() || rows.length === 0) return;
    this.aiService.predictions('LEAD', rows.map((r) => r.id)).subscribe({
      next: (res) => {
        if (res.success) this.predictions.set(res.data);
      },
      error: () => {
        // Leave the column showing "—"; the list is unaffected.
      },
    });
  }

  private readonly currentFilters = computed<LeadListFilters>(() => ({
    search: this.searchTerm() || undefined,
    behaviour: this.lostOnly() ? ('LOST' as const) : this.behaviourFilter() || undefined,
    leadStatusId: this.lostOnly() ? undefined : this.leadStatusId() || undefined,
    leadTemperatureId: this.leadTemperatureId() || undefined,
    priority: this.priority() || undefined,
    leadSourceId: this.leadSourceId() || undefined,
    industryId: this.industryId() || undefined,
    productId: this.productId() || undefined,
    customerId: this.customerId() || undefined,
    divisionId: this.divisionId() || undefined,
    followUpFilter: this.followUpFilter() || undefined,
    assignedTo: this.assignedTo() || undefined,
  }));

  protected readonly exportUrl = computed(() => this.leadService.exportUrl(this.currentFilters()));
  /** The bulk-action bar's "Export" — the selected rows specifically, not everything matching the current filters. */
  protected readonly bulkExportUrl = computed(() => this.leadService.exportUrl(this.currentFilters(), this.selectedRows().map((r) => r.id)));

  /** Removable chips for every filter currently set, so the bar stays readable once several are applied. */
  protected readonly activeChips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    if (this.leadStatusId()) {
      const name = this.leadStatuses().find((s) => s.id === this.leadStatusId())?.name ?? '…';
      chips.push({ key: 'leadStatusId', label: `Status: ${name}` });
    }
    if (this.leadTemperatureId()) {
      const name = this.leadTemperatures().find((t) => t.id === this.leadTemperatureId())?.name ?? '…';
      chips.push({ key: 'leadTemperatureId', label: `Temperature: ${name}` });
    }
    if (this.priority()) {
      chips.push({ key: 'priority', label: `Priority: ${PRIORITY_LABELS[this.priority() as LeadPriority]}` });
    }
    if (this.leadSourceId()) {
      const name = this.leadSources().find((s) => s.id === this.leadSourceId())?.name ?? '…';
      chips.push({ key: 'leadSourceId', label: `Source: ${name}` });
    }
    if (this.industryId()) {
      const name = this.industries().find((i) => i.id === this.industryId())?.name ?? '…';
      chips.push({ key: 'industryId', label: `Industry: ${name}` });
    }
    if (this.productId()) {
      const name = this.products().find((p) => p.id === this.productId())?.productName ?? '…';
      chips.push({ key: 'productId', label: `Product: ${name}` });
    }
    if (this.customerId()) {
      const name = this.customers().find((c) => c.id === this.customerId())?.customerName ?? '…';
      chips.push({ key: 'customerId', label: `Customer: ${name}` });
    }
    if (this.divisionId()) {
      const name = this.divisionsForFilter().find((d) => d.id === this.divisionId())?.divisionName ?? '…';
      chips.push({ key: 'divisionId', label: `Division: ${name}` });
    }
    if (this.assignedTo()) {
      chips.push({ key: 'assignedTo', label: `Owner: ${this.assignedTo()}` });
    }
    return chips;
  });

  protected readonly hasActiveFilters = computed(() => this.activeChips().length > 0 || this.lostOnly() || !!this.behaviourFilter());

  constructor() {
    this.loadColumnPrefs();
    this.loadMasters();
    this.loadSummary();
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.page.set(1);
      this.load();
    });
    if (!this.applyQueryParamFilters()) this.load();
  }

  /**
   * Lets another screen (the Lead Dashboard's KPI cards, source/owner/division
   * rows) deep-link straight into a filtered Lead List — reuses the exact
   * filter signals the manual filter bar already drives. Returns true if a
   * filter was applied (and the list already reloaded as part of that), so
   * the constructor doesn't also issue an unfiltered initial load.
   */
  private applyQueryParamFilters(): boolean {
    const params = this.route.snapshot.queryParamMap;
    const kpi = params.get('kpi');
    if (kpi && (KPI_KEYS as string[]).includes(kpi)) {
      this.applyKpiFilter(kpi as KpiKey);
      return true;
    }

    const leadSourceId = params.get('leadSourceId');
    const leadTemperatureId = params.get('leadTemperatureId');
    const priority = params.get('priority');
    const assignedTo = params.get('assignedTo');
    const customerId = params.get('customerId');
    const divisionId = params.get('divisionId');
    const behaviour = params.get('behaviour');
    if (!leadSourceId && !leadTemperatureId && !priority && !assignedTo && !customerId && !divisionId && !behaviour) return false;

    if (leadSourceId) this.leadSourceId.set(leadSourceId);
    if (leadTemperatureId) this.leadTemperatureId.set(leadTemperatureId);
    if (priority && LEAD_PRIORITIES.includes(priority as LeadPriority)) this.priority.set(priority as LeadPriority);
    if (assignedTo) this.assignedTo.set(assignedTo);
    if (behaviour === 'LOST') {
      this.lostOnly.set(true);
    } else if (behaviour === 'OPEN' || behaviour === 'QUALIFIED' || behaviour === 'CONVERTED' || behaviour === 'UNQUALIFIED') {
      this.behaviourFilter.set(behaviour);
    }
    if (customerId) {
      this.customerId.set(customerId);
      this.divisionService.list({ customerId, isActive: true, pageSize: 200 }).subscribe({
        next: (res) => { if (res.success) this.divisionsForFilter.set(res.data.items); },
        error: () => undefined,
      });
    }
    if (divisionId) this.divisionId.set(divisionId);

    this.page.set(1);
    this.load();
    return true;
  }

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  protected onFilterChange(): void {
    this.activeQuickView.set('all');
    this.page.set(1);
    this.load();
  }

  protected toggleLostOnly(): void {
    this.activeQuickView.set('all');
    this.lostOnly.update((value) => !value);
    this.behaviourFilter.set('');
    this.page.set(1);
    this.load();
  }

  /** Clicking a KPI card (or a `?kpi=` deep link from the Dashboard) narrows the list to that bucket — the same filter state the manual filters already drive. */
  protected applyKpiFilter(kpi: KpiKey): void {
    this.clearAllFilters(false);
    switch (kpi) {
      case 'total':
        break;
      case 'new':
        this.leadStatusId.set(this.leadStatuses().find((s) => s.code === 'NEW')?.id ?? '');
        break;
      case 'hot':
      case 'warm':
      case 'cold':
        this.leadTemperatureId.set(this.leadTemperatures().find((t) => t.code === kpi.toUpperCase())?.id ?? '');
        break;
      case 'followUpsToday':
        this.followUpFilter.set('today');
        break;
      case 'overdue':
        this.followUpFilter.set('overdue');
        break;
      case 'converted':
        this.behaviourFilter.set('CONVERTED');
        break;
      case 'lost':
        this.lostOnly.set(true);
        break;
    }
    this.page.set(1);
    this.load();
  }

  /** The 9 built-in Quick Views — same filter signals as everything else, just packaged as one-click named tabs (no persisted "Saved Views" subsystem exists anywhere in this app). */
  protected applyQuickView(view: QuickView): void {
    this.activeQuickView.set(view);
    this.clearAllFilters(false);
    switch (view) {
      case 'all':
        break;
      case 'mine':
        this.assignedTo.set(this.auth.user()?.id ?? '');
        break;
      case 'new':
        this.leadStatusId.set(this.leadStatuses().find((s) => s.code === 'NEW')?.id ?? '');
        break;
      case 'hot':
        this.leadTemperatureId.set(this.leadTemperatures().find((t) => t.code === 'HOT')?.id ?? '');
        break;
      case 'qualified':
        this.behaviourFilter.set('QUALIFIED');
        break;
      case 'followUpToday':
        this.followUpFilter.set('today');
        break;
      case 'overdue':
        this.followUpFilter.set('overdue');
        break;
      case 'converted':
        this.behaviourFilter.set('CONVERTED');
        break;
      case 'lost':
        this.lostOnly.set(true);
        break;
    }
    this.page.set(1);
    this.load();
  }

  /* ---------------------------- Drag a lead onto a Quick View ---------------------------- */
  /** Dragging a row onto a Quick View tab (Kanban-bucket style) reclassifies that one lead — reusing the exact purpose-built endpoints the row menu already calls (qualify/convert/mark-lost/assign/update), not a parallel status-change path. */

  protected readonly draggedLeadId = signal<string | null>(null);
  protected readonly dragOverView = signal<QuickView | null>(null);
  private static readonly DROPPABLE_VIEWS: QuickView[] = ['mine', 'new', 'hot', 'qualified', 'converted', 'lost'];

  protected isDroppableQuickView(view: QuickView): boolean {
    return LeadListComponent.DROPPABLE_VIEWS.includes(view);
  }

  protected onRowDragStart(event: DragEvent, lead: Lead): void {
    this.draggedLeadId.set(lead.id);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', lead.id);
    }
  }
  protected onRowDragEnd(): void {
    this.draggedLeadId.set(null);
    this.dragOverView.set(null);
  }
  protected onQuickViewDragOver(event: DragEvent, view: QuickView): void {
    if (!this.draggedLeadId() || !this.isDroppableQuickView(view)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    this.dragOverView.set(view);
  }
  protected onQuickViewDragLeave(view: QuickView): void {
    if (this.dragOverView() === view) this.dragOverView.set(null);
  }
  protected onQuickViewDrop(event: DragEvent, view: QuickView): void {
    event.preventDefault();
    const leadId = this.draggedLeadId();
    this.dragOverView.set(null);
    this.draggedLeadId.set(null);
    if (!leadId || !this.isDroppableQuickView(view)) return;
    const lead = this.rows().find((r) => r.id === leadId);
    if (lead) this.applyQuickViewToLead(lead, view);
  }

  private leadActionCompleted(successMessage: string) {
    return {
      next: (res: { success: boolean; error?: { message: string } }) => {
        if (res.success) { this.toast.success(successMessage); this.load(); }
        else this.toast.error(res.error!.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    };
  }

  private applyQuickViewToLead(lead: Lead, view: QuickView): void {
    switch (view) {
      case 'mine': {
        const me = this.auth.user()?.id;
        if (!me) return;
        this.leadService.assign(lead.id, { assignedTo: me }).subscribe(this.leadActionCompleted(`${lead.leadName} assigned to you.`));
        break;
      }
      case 'new': {
        const status = this.leadStatuses().find((s) => s.code === 'NEW');
        if (!status) { this.toast.error('No "New" status is configured for this tenant.'); return; }
        this.leadService.update(lead.id, { leadStatusId: status.id }).subscribe(this.leadActionCompleted(`${lead.leadName} moved to New.`));
        break;
      }
      case 'hot': {
        const temp = this.leadTemperatures().find((t) => t.code === 'HOT');
        if (!temp) { this.toast.error('No "Hot" temperature is configured for this tenant.'); return; }
        this.leadService.update(lead.id, { leadTemperatureId: temp.id }).subscribe(this.leadActionCompleted(`${lead.leadName} marked Hot.`));
        break;
      }
      case 'qualified':
        this.leadService.qualify(lead.id, {}).subscribe(this.leadActionCompleted(`${lead.leadName} qualified.`));
        break;
      case 'converted':
        this.leadService.convert(lead.id, {}).subscribe(this.leadActionCompleted(`${lead.leadName} converted.`));
        break;
      case 'lost':
        promptDialog(this.dialog, {
          title: 'Mark lead as lost',
          label: 'Reason',
          message: `Why is "${lead.leadName}" being marked lost?`,
          confirmLabel: 'Mark Lost',
          required: true,
        }).subscribe((reason) => {
          if (!reason) return;
          this.leadService.markLost(lead.id, { lostReason: reason }).subscribe(this.leadActionCompleted(`${lead.leadName} marked lost.`));
        });
        break;
    }
  }

  protected removeChip(chip: FilterChip): void {
    this.activeQuickView.set('all');
    switch (chip.key) {
      case 'leadStatusId': this.leadStatusId.set(''); break;
      case 'leadTemperatureId': this.leadTemperatureId.set(''); break;
      case 'priority': this.priority.set(''); break;
      case 'leadSourceId': this.leadSourceId.set(''); break;
      case 'industryId': this.industryId.set(''); break;
      case 'productId': this.productId.set(''); break;
      case 'customerId': this.customerId.set(''); this.divisionId.set(''); this.divisionsForFilter.set([]); break;
      case 'divisionId': this.divisionId.set(''); break;
      case 'assignedTo': this.assignedTo.set(''); break;
    }
    this.page.set(1);
    this.load();
  }

  protected clearAllFilters(reload = true): void {
    this.leadStatusId.set('');
    this.leadTemperatureId.set('');
    this.priority.set('');
    this.leadSourceId.set('');
    this.industryId.set('');
    this.productId.set('');
    this.customerId.set('');
    this.divisionId.set('');
    this.divisionsForFilter.set([]);
    this.assignedTo.set('');
    this.lostOnly.set(false);
    this.behaviourFilter.set('');
    this.followUpFilter.set('');
    if (reload) {
      this.activeQuickView.set('all');
      this.page.set(1);
      this.load();
    }
  }

  protected onPageChange(event: DataTablePageEvent): void {
    this.page.set(event.page);
    this.pageSize.set(event.pageSize);
    this.load();
  }

  protected onSortChange(event: DataTableSortEvent): void {
    this.sortBy.set(event.sortBy);
    this.sortDir.set(event.sortDir);
    this.load();
  }

  protected readonly sortOptions: Array<{ label: string; sortBy: string; sortDir: 'asc' | 'desc' }> = [
    { label: 'Newest first', sortBy: 'createdAt', sortDir: 'desc' },
    { label: 'Oldest first', sortBy: 'createdAt', sortDir: 'asc' },
    { label: 'Lead name A–Z', sortBy: 'leadName', sortDir: 'asc' },
    { label: 'Lead name Z–A', sortBy: 'leadName', sortDir: 'desc' },
    { label: 'Closing date', sortBy: 'expectedClosingDate', sortDir: 'asc' },
  ];
  protected applySortOption(option: { sortBy: string; sortDir: 'asc' | 'desc' }): void {
    this.onSortChange({ sortBy: option.sortBy, sortDir: option.sortDir });
  }

  protected refresh(): void {
    this.load();
    this.loadSummary();
  }

  protected onRowClick(row: Lead): void {
    void this.router.navigate(['/leads', row.id]);
  }

  protected createLead(): void {
    void this.router.navigate(['/leads', 'new']);
  }

  /* ---------------------------- Row menu actions ---------------------------- */

  protected editLead(lead: Lead): void {
    // Overview tab already *is* the inline edit form (`lead-detail.component.html:142`) — Edit and View land on the same page.
    void this.router.navigate(['/leads', lead.id]);
  }
  protected addFollowUpFor(lead: Lead): void {
    void this.router.navigate(['/leads', lead.id], { queryParams: { tab: 'follow-ups' } });
  }
  protected addActivityFor(lead: Lead): void {
    void this.router.navigate(['/leads', lead.id], { queryParams: { tab: 'activities' } });
  }
  protected uploadAttachmentFor(lead: Lead): void {
    void this.router.navigate(['/leads', lead.id], { queryParams: { tab: 'documents' } });
  }

  protected createOpportunityFrom(lead: Lead): void {
    this.opportunityService.convertLead(lead.id, {}).subscribe({
      next: (res) => {
        if (res.success) {
          this.toast.success(`Opportunity ${res.data.opportunityNumber} created.`);
          void this.router.navigate(['/crm/opportunities', res.data.id]);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected changeOwnerFor(lead: Lead, ownerId: string): void {
    this.leadService.update(lead.id, { assignedTo: ownerId }).subscribe({
      next: (res) => {
        if (res.success) { this.toast.success('Owner updated.'); this.load(); }
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }
  protected changeStatusFor(lead: Lead, statusId: string): void {
    this.leadService.update(lead.id, { leadStatusId: statusId }).subscribe({
      next: (res) => {
        if (res.success) { this.toast.success('Status updated.'); this.load(); }
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }
  protected changePriorityFor(lead: Lead, priority: LeadPriority): void {
    this.leadService.update(lead.id, { priority }).subscribe({
      next: (res) => {
        if (res.success) { this.toast.success('Priority updated.'); this.load(); }
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  /* ---------------------------- Bulk actions ---------------------------- */

  protected readonly bulkActionBusy = signal(false);

  private runBulkPatch(patch: { assignedTo?: string; leadStatusId?: string; priority?: LeadPriority }, successMessage: string): void {
    const ids = this.selectedRows().map((r) => r.id);
    if (ids.length === 0) return;
    this.bulkActionBusy.set(true);
    this.leadService.bulkUpdate({ ids, patch }).subscribe({
      next: (res) => {
        this.bulkActionBusy.set(false);
        if (res.success) {
          const { updated, failed } = res.data;
          if (failed > 0) this.toast.error(`${updated} updated, ${failed} failed.`);
          else this.toast.success(successMessage.replace('{n}', String(updated)));
          this.selectedRows.set([]);
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.bulkActionBusy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected bulkAssignOwner(ownerId: string): void {
    this.runBulkPatch({ assignedTo: ownerId }, '{n} lead(s) reassigned.');
  }
  protected bulkChangeStatus(statusId: string): void {
    this.runBulkPatch({ leadStatusId: statusId }, '{n} lead(s) updated.');
  }
  protected bulkChangePriority(priority: LeadPriority): void {
    this.runBulkPatch({ priority }, '{n} lead(s) updated.');
  }

  /* ---------------------------- CSV Import ---------------------------- */

  protected readonly showImportDialog = signal(false);
  protected readonly importing = signal(false);
  protected readonly importResult = signal<{ imported: number; failed: number; results: Array<{ row: number; success: boolean; leadNumber?: string; message?: string }> } | null>(null);

  protected openImportDialog(): void {
    this.importResult.set(null);
    this.showImportDialog.set(true);
  }
  protected closeImportDialog(): void {
    this.showImportDialog.set(false);
  }
  protected onImportFileSelected(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.importing.set(true);
    this.leadService.importCsv(file).subscribe({
      next: (res) => {
        this.importing.set(false);
        if (res.success) {
          this.importResult.set(res.data);
          if (res.data.imported > 0) this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.importing.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  /* ---------------------------- Quick Preview drawer ---------------------------- */

  protected readonly previewLead = signal<Lead | null>(null);

  protected openPreview(lead: Lead, event?: Event): void {
    event?.stopPropagation();
    this.previewLead.set(lead);
  }
  protected closePreview(): void {
    this.previewLead.set(null);
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.closePreview();
    this.closeImportDialog();
  }

  /* ---------------------------- Columns panel ---------------------------- */

  protected toggleColumnsPanel(): void {
    this.showColumnsPanel.update((v) => !v);
  }
  protected columnLabel(key: string): string {
    return LeadListComponent.DEFAULT_COLUMNS.find((c) => c.key === key)?.label ?? key;
  }
  protected get orderedDataColumnKeys(): string[] {
    return this.columnOrder();
  }
  protected isColumnVisible(key: string): boolean {
    return !this.hiddenColumnKeys().has(key);
  }
  protected toggleColumnVisibility(key: string): void {
    this.hiddenColumnKeys.update((set) => {
      const next = new Set(set);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    this.saveColumnPrefs();
  }
  protected onColumnsDrop(event: CdkDragDrop<string[]>): void {
    const order = [...this.columnOrder()];
    moveItemInArray(order, event.previousIndex, event.currentIndex);
    this.columnOrder.set(order);
    this.saveColumnPrefs();
  }
  protected resetColumns(): void {
    this.columnOrder.set(LeadListComponent.DEFAULT_COLUMNS.map((c) => c.key));
    this.hiddenColumnKeys.set(new Set());
    this.saveColumnPrefs();
  }
  private saveColumnPrefs(): void {
    try {
      localStorage.setItem(LeadListComponent.COLUMN_PREFS_KEY, JSON.stringify({ order: this.columnOrder(), hidden: [...this.hiddenColumnKeys()] }));
    } catch {
      // A full/unavailable localStorage should never block the page — same discipline as the Create wizard's draft autosave.
    }
  }
  private loadColumnPrefs(): void {
    try {
      const raw = localStorage.getItem(LeadListComponent.COLUMN_PREFS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { order?: string[]; hidden?: string[] };
      const validKeys = new Set(LeadListComponent.DEFAULT_COLUMNS.map((c) => c.key));
      const order = (parsed.order ?? []).filter((k) => validKeys.has(k));
      // Any column added since a viewer last saved their prefs still appears (appended), rather than silently vanishing.
      for (const key of validKeys) if (!order.includes(key)) order.push(key);
      this.columnOrder.set(order);
      this.hiddenColumnKeys.set(new Set((parsed.hidden ?? []).filter((k) => validKeys.has(k))));
    } catch {
      // Malformed/foreign localStorage content — fall back to defaults rather than breaking the page.
    }
  }

  protected isFollowUpOverdue(row: Lead): boolean {
    return !!row.nextFollowUpDate && row.nextFollowUpDate < new Date().toISOString().slice(0, 10);
  }

  protected followUpTypeLabel(type: string | null | undefined): string {
    return type ? type.charAt(0) + type.slice(1).toLowerCase() : '';
  }

  /** Indian lakh/crore compact currency — same convention as the Lead Dashboard (`dashboard.component.ts`), so the two screens agree on what "₹25L" means. */
  protected formatCompactCurrency(value: number | null | undefined): string {
    const v = value ?? 0;
    const abs = Math.abs(v);
    if (abs >= 1_00_00_000) return `₹${(abs / 1_00_00_000).toFixed(2)} Cr`;
    if (abs >= 1_00_000) return `₹${(abs / 1_00_000).toFixed(2)} L`;
    if (abs >= 1_000) return `₹${(abs / 1_000).toFixed(1)}K`;
    return `₹${abs.toFixed(0)}`;
  }

  protected initials(name: string): string {
    const parts = name.trim().split(/\s+/);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase();
  }

  protected productBadge(row: Lead): string | null {
    if (!row.firstProductName) return null;
    const extra = (row.productCount ?? 1) - 1;
    return extra > 0 ? `${row.firstProductName} +${extra} more` : row.firstProductName;
  }

  /** Quick-action link builders — plain `tel:`/`mailto:`/`wa.me` links, no backend involved. */
  protected callHref(row: Lead): string | null {
    return row.mobile ? `tel:${row.mobile}` : null;
  }
  protected emailHref(row: Lead): string | null {
    return row.email ? `mailto:${row.email}` : null;
  }
  protected whatsappHref(row: Lead): string | null {
    if (!row.mobile) return null;
    return `https://wa.me/${row.mobile.replace(/[^0-9]/g, '')}`;
  }

  protected deleteLead(lead: Lead, event: Event): void {
    event.stopPropagation();
    confirmDialog(this.dialog, {
      title: 'Delete lead',
      message: `Delete "${lead.leadName}" (${lead.leadNumber})? This cannot be undone.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.leadService.delete(lead.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Lead deleted.');
            this.load();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  protected bulkDelete(): void {
    const selected = this.selectedRows();
    if (selected.length === 0) return;

    confirmDialog(this.dialog, {
      title: 'Delete leads',
      message: `Delete ${selected.length} selected lead${selected.length === 1 ? '' : 's'}? This cannot be undone.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.bulkDeleting.set(true);
      forkJoin(selected.map((lead) => this.leadService.delete(lead.id))).subscribe({
        next: (results) => {
          this.bulkDeleting.set(false);
          const failed = results.filter((r) => !r.success).length;
          if (failed > 0) {
            this.toast.error(`${failed} of ${selected.length} could not be deleted.`);
          } else {
            this.toast.success(`${selected.length} lead${selected.length === 1 ? '' : 's'} deleted.`);
          }
          this.selectedRows.set([]);
          this.load();
        },
        error: (err: unknown) => {
          this.bulkDeleting.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  private load(): void {
    this.loading.set(true);

    const filters: LeadListFilters = {
      ...this.currentFilters(),
      page: this.page(),
      pageSize: this.pageSize(),
      sortBy: this.sortBy() as LeadListFilters['sortBy'],
      sortDir: this.sortDir(),
    };

    this.leadService.list(filters).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) {
          this.rows.set(res.data.items);
          this.total.set(res.data.total);
          this.loadPredictions(res.data.items);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
