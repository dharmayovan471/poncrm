import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../core/api/api-error.util';
import { PermissionService } from '../../core/auth/permission.service';
import { BrandLoaderComponent } from '../../shared/components/brand-loader/brand-loader.component';
import { BreadcrumbComponent } from '../../shared/components/breadcrumb/breadcrumb.component';
import type { CrmMasterRow } from '../crm/models/crm-master.models';
import { CrmMasterService } from '../crm/services/crm-master.service';
import type { TenantUserListItem } from '../settings/models/tenant-user.models';
import { TenantUserService } from '../settings/services/tenant-user.service';
import type { LeadDashboardFilters, LeadDashboardOverview, LeadDivisionAnalyticsRow, LeadSalesPersonRow } from '../leads/models/lead.models';
import { DashboardService, type TrendGranularity } from './dashboard.service';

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
  imports: [
    DatePipe,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    RouterLink,
    BreadcrumbComponent,
    BrandLoaderComponent,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent {
  private readonly dashboardService = inject(DashboardService);
  private readonly masterService = inject(CrmMasterService);
  private readonly userService = inject(TenantUserService);
  private readonly permissions = inject(PermissionService);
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
  protected readonly assignedTo = signal('');
  protected readonly salesTeamId = signal('');
  protected readonly leadSourceId = signal('');
  protected readonly industryId = signal('');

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

  protected readonly currentFilters = computed<LeadDashboardFilters>(() => {
    const dateRange = this.resolveDateRange();
    return {
      dateFrom: dateRange.dateFrom,
      dateTo: dateRange.dateTo,
      assignedTo: this.assignedTo() || undefined,
      salesTeamId: this.salesTeamId() || undefined,
      leadSourceId: this.leadSourceId() || undefined,
      industryId: this.industryId() || undefined,
    };
  });

  /** SVG geometry for the hand-rolled Created/Qualified/Won trend chart — no charting library exists anywhere in this app. */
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
    }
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

  protected goToLeads(params: Record<string, string>): void {
    void this.router.navigate(['/leads'], { queryParams: params });
  }

  /** `kpi` reuses Lead List's own `applyKpiFilter` bucket lookup (`apps/shell/src/app/features/leads/lead-list/lead-list.component.ts`) — the exact same mechanism its in-page KPI strip already drives, just triggered from a query param instead of a click. */
  protected goToLeadsByKpi(kpi: string): void {
    this.goToLeads({ kpi });
  }

  protected goToLeadsByBehaviour(behaviour: string): void {
    this.goToLeads({ behaviour });
  }

  protected goToLeadsByTemperatureCode(code: string | null): void {
    if (code) this.goToLeadsByKpi(code.toLowerCase());
  }

  protected goToLeadsBySource(source: string): void {
    const match = this.leadSources().find((s) => s.name === source);
    if (match) this.goToLeads({ leadSourceId: match.id });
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
