import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';
import { CUSTOMER_STATUSES, FEASIBILITY_STATUSES, FOLLOWUP_STATUSES, FOLLOWUP_TYPES, PERMISSIONS, type CustomerCategory } from '@pon/shared';

import { extractApiError } from '../../core/api/api-error.util';
import { PermissionService } from '../../core/auth/permission.service';
import { BrandLoaderComponent } from '../../shared/components/brand-loader/brand-loader.component';
import { BreadcrumbComponent } from '../../shared/components/breadcrumb/breadcrumb.component';
import { MultiSelectComponent, type MultiSelectOption } from '../../shared/components/multi-select/multi-select.component';
import { promptDialog } from '../../shared/components/prompt-dialog/prompt-dialog.component';
import { ToastService } from '../../core/notifications/toast.service';
import { SavedFilterService, type SavedDashboardFilter } from '../../shared/services/saved-filter.service';
import type { CrmMasterRow } from '../crm/models/crm-master.models';
import { CrmMasterService } from '../crm/services/crm-master.service';
import type { Product } from '../purchase/models/purchase.models';
import { ProductService } from '../purchase/services/purchase.service';
import type { TenantUserListItem } from '../settings/models/tenant-user.models';
import { TenantUserService } from '../settings/services/tenant-user.service';
import type { LeadDashboardFilters, LeadDashboardOverview, LeadDivisionAnalyticsRow, LeadSalesPersonRow } from '../leads/models/lead.models';
import { DashboardService, type TrendGranularity } from './dashboard.service';
import { AutoCapitalizeDirective } from '../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

/** Mirrors `md-dashboard.component.ts`'s own preset list/conventions (Sunday-start week, `dateTo` pinned to today) — the app's one established pattern for this kind of filter bar. */
const RANGE_PRESETS = [
  { code: 'TODAY', label: 'Today' },
  { code: 'THIS_WEEK', label: 'This Week' },
  { code: 'THIS_MONTH', label: 'This Month' },
  { code: 'THIS_QUARTER', label: 'This Quarter' },
  { code: 'THIS_YEAR', label: 'This Year' },
  { code: 'ALL', label: 'All Time' },
  { code: 'CUSTOM', label: 'Custom Range' },
] as const;
type RangeCode = (typeof RANGE_PRESETS)[number]['code'];

export const TREND_GRANULARITIES: Array<{ value: TrendGranularity; label: string }> = [
  { value: 'daily', label: 'Day' },
  { value: 'weekly', label: 'Week' },
  { value: 'monthly', label: 'Month' },
];

/** Lead Dashboard: one filtered, aggregated payload (`DashboardService.overview`) driving every KPI/chart/table on the page — architecturally mirrors `md-dashboard.component.ts`. */
@Component({
  selector: 'app-dashboard',
  imports: [DatePipe,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    RouterLink,
    BreadcrumbComponent,
    BrandLoaderComponent,
    MultiSelectComponent, AutoCapitalizeDirective],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent {
  private readonly dashboardService = inject(DashboardService);
  private readonly masterService = inject(CrmMasterService);
  private readonly userService = inject(TenantUserService);
  private readonly productService = inject(ProductService);
  private readonly savedFilterService = inject(SavedFilterService);
  private readonly permissions = inject(PermissionService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly data = signal<LeadDashboardOverview | null>(null);
  protected readonly lastUpdated = signal<Date | null>(null);
  protected readonly refreshing = signal(false);
  protected readonly trendLoading = signal(false);

  protected readonly rangePresets = RANGE_PRESETS;
  protected readonly range = signal<RangeCode>('THIS_MONTH');
  protected readonly customFrom = signal('');
  protected readonly customTo = signal('');
  /** What the date range filters against — a lead's own creation, or a follow-up scheduled in that window. */
  protected readonly dateBasis = signal<'CREATED' | 'FOLLOW_UP'>('CREATED');
  protected readonly assignedToIds = signal<string[]>([]);
  protected readonly customerTypeIds = signal<string[]>([]);
  protected readonly search = signal('');
  protected readonly salesTeamId = signal('');
  protected readonly leadSourceId = signal('');
  protected readonly industryId = signal('');

  // Advanced Filters panel — everything below is deliberately kept out of the
  // top bar (spec's own UI suggestion) and only takes effect on "Apply", so
  // ticking six boxes in a row does not fire six requests.
  protected readonly advancedOpen = signal(false);
  protected readonly companyName = signal('');
  protected readonly customerStatus = signal('');
  protected readonly productTypeIds = signal<string[]>([]);
  protected readonly productId = signal('');
  protected readonly requirementStatus = signal('');
  protected readonly followUpStatus = signal('');
  protected readonly followUpType = signal('');
  protected readonly followUpAssignedTo = signal('');
  protected readonly nextFollowUpDate = signal('');
  protected readonly overdueFollowUpsOnly = signal(false);

  protected readonly customerStatuses = CUSTOMER_STATUSES;
  protected readonly feasibilityStatuses = FEASIBILITY_STATUSES;
  protected readonly followUpStatuses = FOLLOWUP_STATUSES;
  protected readonly followUpTypes = FOLLOWUP_TYPES;

  protected readonly granularities = TREND_GRANULARITIES;
  protected readonly trendGranularity = signal<TrendGranularity>('monthly');

  // Filter option sources — each loaded only when the viewer actually holds
  // the permission its own endpoint requires (same guarded pattern as
  // `md-dashboard.component.ts`), so a filter dropdown never costs a
  // permanent 403 on every page load for someone who can't see it anyway.
  protected readonly users = signal<TenantUserListItem[]>([]);
  protected readonly salesTeams = signal<CrmMasterRow[]>([]);
  protected readonly leadSources = signal<CrmMasterRow[]>([]);
  protected readonly industries = signal<CrmMasterRow[]>([]);
  protected readonly customerTypes = signal<CrmMasterRow[]>([]);
  protected readonly productTypes = signal<CrmMasterRow[]>([]);
  protected readonly products = signal<Product[]>([]);
  protected readonly savedFilters = signal<SavedDashboardFilter[]>([]);

  protected readonly userOptions = computed<MultiSelectOption[]>(() =>
    this.users().map((u) => ({ id: u.id, label: `${u.firstName} ${u.lastName}`.trim() })),
  );
  protected readonly customerTypeOptions = computed<MultiSelectOption[]>(() =>
    this.customerTypes().map((t) => ({ id: t.id, label: t.name })),
  );
  protected readonly productTypeOptions = computed<MultiSelectOption[]>(() =>
    this.productTypes().map((t) => ({ id: t.id, label: t.name })),
  );

  /** Count of advanced filters actually set, shown on the panel's toggle so a collapsed panel is never a filter nobody remembers is on. */
  protected readonly advancedCount = computed(() => {
    let n = 0;
    if (this.companyName()) n++;
    if (this.customerStatus()) n++;
    if (this.productTypeIds().length) n++;
    if (this.productId()) n++;
    if (this.requirementStatus()) n++;
    if (this.followUpStatus()) n++;
    if (this.followUpType()) n++;
    if (this.followUpAssignedTo()) n++;
    if (this.nextFollowUpDate()) n++;
    if (this.overdueFollowUpsOnly()) n++;
    if (this.salesTeamId()) n++;
    if (this.leadSourceId()) n++;
    if (this.industryId()) n++;
    return n;
  });

  protected readonly currentFilters = computed<LeadDashboardFilters>(() => {
    const dateRange = this.resolveDateRange();
    return {
      dateFrom: dateRange.dateFrom,
      dateTo: dateRange.dateTo,
      dateBasis: this.dateBasis(),
      assignedToIds: this.assignedToIds().join(',') || undefined,
      salesTeamId: this.salesTeamId() || undefined,
      leadSourceId: this.leadSourceId() || undefined,
      industryId: this.industryId() || undefined,
      search: this.search().trim() || undefined,
      companyName: this.companyName().trim() || undefined,
      customerTypeIds: this.customerTypeIds().join(',') || undefined,
      customerStatus: this.customerStatus() || undefined,
      productId: this.productId() || undefined,
      productTypeIds: this.productTypeIds().join(',') || undefined,
      requirementStatus: this.requirementStatus() || undefined,
      followUpStatus: this.followUpStatus() || undefined,
      followUpType: this.followUpType() || undefined,
      followUpAssignedTo: this.followUpAssignedTo() || undefined,
      nextFollowUpDate: this.nextFollowUpDate() || undefined,
      overdueFollowUpsOnly: this.overdueFollowUpsOnly() || undefined,
    };
  });

  /** SVG geometry for the hand-rolled Created/Qualified/Converted trend chart — no charting library exists anywhere in this app. */
  protected readonly trendMax = computed(() => {
    const points = this.data()?.trend ?? [];
    return Math.max(1, ...points.map((p) => Math.max(p.created, p.qualified, p.won)));
  });

  protected readonly followUpTrendMax = computed(() => {
    const points = this.data()?.followUpTrend ?? [];
    return Math.max(1, ...points.map((p) => Math.max(p.scheduled, p.completed)));
  });

  protected readonly funnelMax = computed(() => Math.max(1, ...(this.data()?.funnel ?? []).map((s) => s.count)));

  constructor() {
    if (this.permissions.has(PERMISSIONS.USER_VIEW)) {
      this.userService.list({ pageSize: 100, isActive: true }).subscribe({
        next: (res) => { if (res.success) this.users.set(res.data.items); },
        error: () => undefined,
      });
    }
    if (this.permissions.has(PERMISSIONS.CRM_MASTER_VIEW)) {
      this.masterService.list('sales-teams', { pageSize: 100, isActive: true }).subscribe({
        next: (res) => { if (res.success) this.salesTeams.set(res.data.items); },
        error: () => undefined,
      });
      this.masterService.list('lead-sources', { pageSize: 100, isActive: true }).subscribe({
        next: (res) => { if (res.success) this.leadSources.set(res.data.items); },
        error: () => undefined,
      });
      this.masterService.list('industries', { pageSize: 100, isActive: true }).subscribe({
        next: (res) => { if (res.success) this.industries.set(res.data.items); },
        error: () => undefined,
      });
      this.masterService.list('customer-types', { pageSize: 100, isActive: true }).subscribe({
        next: (res) => { if (res.success) this.customerTypes.set(res.data.items); },
        error: () => undefined,
      });
      this.masterService.list('product-types', { pageSize: 100, isActive: true }).subscribe({
        next: (res) => { if (res.success) this.productTypes.set(res.data.items); },
        error: () => undefined,
      });
    }
    if (this.permissions.has(PERMISSIONS.PRODUCT_VIEW)) {
      this.productService.list({ pageSize: 200 }).subscribe({
        next: (res) => { if (res.success) this.products.set(res.data.items); },
        error: () => undefined,
      });
    }
    this.loadSavedFilterList();
    this.load();
  }

  /** Sunday-start week, `dateTo` pinned to today — identical convention to `md-dashboard.component.ts`'s `resolveRange()`. */
  private resolveDateRange(): { dateFrom?: string; dateTo?: string } {
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const now = new Date();

    switch (this.range()) {
      case 'TODAY':
        return { dateFrom: iso(now), dateTo: iso(now) };
      case 'THIS_WEEK': {
        const start = new Date(now);
        start.setDate(now.getDate() - now.getDay());
        return { dateFrom: iso(start), dateTo: iso(now) };
      }
      case 'THIS_MONTH':
        return { dateFrom: iso(new Date(now.getFullYear(), now.getMonth(), 1)), dateTo: iso(now) };
      case 'THIS_QUARTER': {
        const q = Math.floor(now.getMonth() / 3) * 3;
        return { dateFrom: iso(new Date(now.getFullYear(), q, 1)), dateTo: iso(now) };
      }
      case 'THIS_YEAR':
        return { dateFrom: iso(new Date(now.getFullYear(), 0, 1)), dateTo: iso(now) };
      case 'CUSTOM':
        return { dateFrom: this.customFrom() || undefined, dateTo: this.customTo() || undefined };
      default:
        return {};
    }
  }

  protected onFilterChange(): void {
    this.load();
  }

  /* ------------------------- Advanced Filters panel ------------------------ */

  protected toggleAdvanced(): void {
    this.advancedOpen.set(!this.advancedOpen());
  }

  /** Every advanced control is deliberately silent on its own — this is the one action that actually re-runs the dashboard, so ticking several boxes costs one request, not one per tick. */
  protected applyAdvanced(): void {
    this.load();
  }

  protected resetAdvanced(): void {
    this.companyName.set('');
    this.customerStatus.set('');
    this.productTypeIds.set([]);
    this.productId.set('');
    this.requirementStatus.set('');
    this.followUpStatus.set('');
    this.followUpType.set('');
    this.followUpAssignedTo.set('');
    this.nextFollowUpDate.set('');
    this.overdueFollowUpsOnly.set(false);
    this.salesTeamId.set('');
    this.leadSourceId.set('');
    this.industryId.set('');
    this.load();
  }

  /* ------------------------------ Saved views ------------------------------ */

  private loadSavedFilterList(): void {
    this.savedFilterService.list('LEAD_DASHBOARD').subscribe({
      next: (res) => { if (res.success) this.savedFilters.set(res.data); },
      error: () => undefined,
    });
  }

  /** Captures every filter currently in effect — top bar and advanced alike — under a name the user gives it. */
  protected saveCurrentFilter(): void {
    promptDialog(this.dialog, {
      title: 'Save this view',
      label: 'Name',
      message: 'Every filter currently applied — date range, customer type, sales person and the rest — is saved under this name.',
      confirmLabel: 'Save',
      maxLength: 150,
    }).subscribe((name) => {
      if (!name) return;
      this.savedFilterService.save('LEAD_DASHBOARD', name, this.currentFilters() as unknown as Record<string, unknown>).subscribe({
        next: (res) => {
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`Saved as "${name}".`);
          this.loadSavedFilterList();
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /** Replays a saved view exactly as it was captured — the range preset itself is not stored, so the dates land as a Custom Range showing precisely what was saved. */
  protected loadSavedFilter(saved: SavedDashboardFilter): void {
    const f = saved.filters as LeadDashboardFilters;
    this.range.set('CUSTOM');
    this.customFrom.set(f.dateFrom ?? '');
    this.customTo.set(f.dateTo ?? '');
    this.dateBasis.set(f.dateBasis ?? 'CREATED');
    this.assignedToIds.set(f.assignedToIds ? f.assignedToIds.split(',').filter(Boolean) : []);
    this.salesTeamId.set(f.salesTeamId ?? '');
    this.leadSourceId.set(f.leadSourceId ?? '');
    this.industryId.set(f.industryId ?? '');
    this.search.set(f.search ?? '');
    this.companyName.set(f.companyName ?? '');
    this.customerTypeIds.set(f.customerTypeIds ? f.customerTypeIds.split(',').filter(Boolean) : []);
    this.customerStatus.set(f.customerStatus ?? '');
    this.productId.set(f.productId ?? '');
    this.productTypeIds.set(f.productTypeIds ? f.productTypeIds.split(',').filter(Boolean) : []);
    this.requirementStatus.set(f.requirementStatus ?? '');
    this.followUpStatus.set(f.followUpStatus ?? '');
    this.followUpType.set(f.followUpType ?? '');
    this.followUpAssignedTo.set(f.followUpAssignedTo ?? '');
    this.nextFollowUpDate.set(f.nextFollowUpDate ?? '');
    this.overdueFollowUpsOnly.set(f.overdueFollowUpsOnly ?? false);
    this.load();
  }

  protected deleteSavedFilter(saved: SavedDashboardFilter, event: Event): void {
    event.stopPropagation();
    this.savedFilterService.delete(saved.id).subscribe({
      next: (res) => {
        if (res.success) this.savedFilters.update((list) => list.filter((f) => f.id !== saved.id));
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected load(): void {
    this.state.set('loading');
    this.errorMessage.set(null);
    this.dashboardService.overview(this.currentFilters(), this.trendGranularity()).subscribe({
      next: (res) => {
        if (res.success) {
          this.data.set(res.data);
          this.lastUpdated.set(new Date());
          this.state.set('ready');
        } else {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected refresh(): void {
    this.refreshing.set(true);
    this.dashboardService.overview(this.currentFilters(), this.trendGranularity()).subscribe({
      next: (res) => {
        this.refreshing.set(false);
        if (res.success) {
          this.data.set(res.data);
          this.lastUpdated.set(new Date());
        }
      },
      error: () => this.refreshing.set(false),
    });
  }

  /** Only the trend series is swapped in — the rest of the screen stays put rather than flashing to a loading state for a chart-granularity toggle. */
  protected setGranularity(value: TrendGranularity): void {
    if (this.trendGranularity() === value) return;
    this.trendGranularity.set(value);
    this.trendLoading.set(true);
    this.dashboardService.overview(this.currentFilters(), value).subscribe({
      next: (res) => {
        this.trendLoading.set(false);
        if (res.success) this.data.update((d) => (d ? { ...d, trend: res.data.trend } : d));
      },
      error: () => this.trendLoading.set(false),
    });
  }

  protected time(d: Date | null): string {
    if (!d) return '—';
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  /* ---------------------------- Navigation ---------------------------- */

  /**
   * Every dashboard filter currently in effect, as flat query-param strings —
   * the same shape `LeadListComponent.applyQueryParamFilters()` reads. Every
   * drill-down below starts from this, so a click never narrows the list to
   * less than what the card it came from was already scoped by: the date
   * range, Date Based On, Customer Type, Sales Person and everything else in
   * the top bar and Advanced Filters panel travel with it.
   */
  private dashboardFiltersAsQueryParams(): Record<string, string> {
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(this.currentFilters())) {
      if (value === undefined || value === null || value === '') continue;
      params[key] = String(value);
    }
    return params;
  }

  /**
   * Navigates to Lead List with the dashboard's own active filters plus
   * whichever specific condition produced the number that was clicked — the
   * specific condition wins where the two would otherwise disagree (e.g.
   * clicking one bar in "Lead Source Performance" while the top bar has no
   * source filter of its own set already narrows further).
   */
  protected goToLeads(params: Record<string, string>): void {
    void this.router.navigate(['/leads'], { queryParams: { ...this.dashboardFiltersAsQueryParams(), ...params } });
  }

  /** `kpi` reuses Lead List's own `applyKpiFilter` bucket lookup (`apps/shell/src/app/features/leads/lead-list/lead-list.component.ts`) — the exact same mechanism its in-page KPI strip already drives, just triggered from a query param instead of a click. */
  protected goToLeadsByKpi(kpi: string): void {
    this.goToLeads({ kpi });
  }

  protected goToLeadsByBehaviour(behaviour: string): void {
    this.goToLeads({ behaviour });
  }

  /** The shared new/ex/repeat Customer Type classification — same field on Leads and Opportunities. */
  protected goToLeadsByCustomerCategory(customerCategory: CustomerCategory): void {
    this.goToLeads({ customerCategory });
  }

  protected goToLeadsByTemperatureCode(code: string | null): void {
    if (code) this.goToLeadsByKpi(code.toLowerCase());
  }

  protected goToLeadsBySource(row: { sourceId: string | null }): void {
    if (row.sourceId) this.goToLeads({ leadSourceId: row.sourceId });
  }

  protected goToLeadsByStatus(row: { statusId: string | null }): void {
    if (row.statusId) this.goToLeads({ leadStatusId: row.statusId });
  }

  protected goToLeadsByStage(row: { stageId: string }): void {
    this.goToLeads({ leadStageId: row.stageId });
  }

  /** Each value names exactly one Follow-up Activity tile — see `buildLeadFilterConditions`'s comment for what each means. */
  protected goToLeadsByFollowUp(filter: 'today' | 'overdue' | 'upcoming' | 'completed'): void {
    this.goToLeads({ followUpFilter: filter });
  }

  protected goToLeadsByOwner(ownerId: string | null): void {
    if (ownerId) this.goToLeads({ assignedTo: ownerId });
  }

  protected goToLeadsByDivision(row: LeadDivisionAnalyticsRow): void {
    if (row.customerId && row.divisionId) this.goToLeads({ customerId: row.customerId, divisionId: row.divisionId });
  }

  protected goToLead(id: string): void {
    void this.router.navigate(['/leads', id]);
  }

  protected goToCustomer(id: string): void {
    void this.router.navigate(['/crm/customers', id]);
  }

  /* ---------------------------- Formatting ---------------------------- */

  /** Indian lakh/crore compact currency, matching every other figure in this app (`₹` — there is no per-tenant currency service; `md-dashboard.component.ts` hardcodes the same symbol). */
  protected formatCompactCurrency(value: number | null | undefined): string {
    const v = value ?? 0;
    const sign = v < 0 ? '-' : '';
    const abs = Math.abs(v);
    if (abs >= 1_00_00_000) return `${sign}₹${(abs / 1_00_00_000).toFixed(2)} Cr`;
    if (abs >= 1_00_000) return `${sign}₹${(abs / 1_00_000).toFixed(2)} L`;
    if (abs >= 1_000) return `${sign}₹${(abs / 1_000).toFixed(1)}K`;
    return `${sign}₹${abs.toFixed(0)}`;
  }

  protected deltaClass(value: number | null): string {
    if (value === null) return 'text-gray-400 dark:text-gray-500';
    if (value > 0) return 'text-green-600 dark:text-green-400';
    if (value < 0) return 'text-red-600 dark:text-red-400';
    return 'text-gray-500 dark:text-gray-400';
  }

  protected deltaIcon(value: number | null): string {
    if (value === null) return 'remove';
    if (value > 0) return 'trending_up';
    if (value < 0) return 'trending_down';
    return 'trending_flat';
  }

  protected deltaLabel(value: number | null): string {
    if (value === null) return 'no prior period';
    const sign = value > 0 ? '+' : '';
    return `${sign}${value}%`;
  }

  protected initials(name: string | null): string {
    if (!name) return '—';
    const parts = name.trim().split(/\s+/);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase();
  }

  protected barWidth(value: number, max: number): string {
    return `${Math.max(2, Math.round((value / max) * 100))}%`;
  }

  /** SVG polyline point-string for one of the trend chart's three series — hand-rolled, no charting library exists anywhere in this app. viewBox is `0 0 100 40`. */
  protected trendPolyline(key: 'created' | 'qualified' | 'won'): string {
    const points = this.data()?.trend ?? [];
    if (points.length === 0) return '';
    const max = this.trendMax();
    const step = points.length > 1 ? 100 / (points.length - 1) : 0;
    return points.map((p, i) => `${(i * step).toFixed(1)},${(40 - (p[key] / max) * 38).toFixed(1)}`).join(' ');
  }

  protected trendPointX(index: number, total: number): number {
    return total > 1 ? (index * 100) / (total - 1) : 50;
  }

  protected rankBadgeClass(rank: number): string {
    if (rank === 1) return 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300';
    if (rank === 2) return 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200';
    if (rank === 3) return 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300';
    return 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400';
  }

  protected topPerformerLabel(row: LeadSalesPersonRow): string {
    return row.rank === 1 ? 'Top performer' : `#${row.rank}`;
  }
}
