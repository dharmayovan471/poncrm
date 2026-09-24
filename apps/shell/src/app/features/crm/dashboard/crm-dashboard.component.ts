import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import type { CustomerCategory } from '@pon/shared';

import { ApiService } from '../../../core/api/api.service';
import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { MultiSelectComponent, type MultiSelectOption } from '../../../shared/components/multi-select/multi-select.component';
import { promptDialog } from '../../../shared/components/prompt-dialog/prompt-dialog.component';
import { SavedFilterService, type SavedDashboardFilter } from '../../../shared/services/saved-filter.service';
import type { TenantUserListItem } from '../../settings/models/tenant-user.models';
import { TenantUserService } from '../../settings/services/tenant-user.service';
import type { CrmMasterRow } from '../models/crm-master.models';
import { CrmMasterService } from '../services/crm-master.service';

interface CrmDashboard {
  kpis: Record<string, number | string>;
  trend: Array<{ month: string; total: number; converted: number }>;
  sources: Array<{ source: string; count: number; value: number }>;
  statuses: Array<{ status: string; colour: string | null; count: number }>;
  funnel: Array<{ stage: string; colour: string | null; probability: number; count: number; value: number; weighted: number }>;
  salespeople: Array<{ owner: string; total: number; converted: number; lost: number; value: number; conversionRate: number }>;
  temperatures: Array<{ temperature: string; colour: string | null; count: number }>;
}

type LoadState = 'loading' | 'ready' | 'error';

/** Date presets, resolved to a concrete range when applied. */
const RANGES = [
  { code: 'ALL', label: 'All time' },
  { code: 'MONTH', label: 'This month' },
  { code: 'QUARTER', label: 'This quarter' },
  { code: 'YEAR', label: 'This year' },
] as const;

@Component({
  selector: 'app-crm-dashboard',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, MultiSelectComponent],
  templateUrl: './crm-dashboard.component.html',
})
export class CrmDashboardComponent {
  private readonly api = inject(ApiService);
  private readonly masterService = inject(CrmMasterService);
  private readonly userService = inject(TenantUserService);
  private readonly savedFilterService = inject(SavedFilterService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);

  protected readonly ranges = RANGES;
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly data = signal<CrmDashboard | null>(null);
  protected readonly territories = signal<CrmMasterRow[]>([]);
  protected readonly customerTypes = signal<CrmMasterRow[]>([]);
  protected readonly users = signal<TenantUserListItem[]>([]);

  protected readonly range = signal<string>('ALL');
  protected readonly territoryId = signal('');
  /** What the date range filters against — a lead/opportunity's own creation, or a follow-up scheduled in that window. */
  protected readonly dateBasis = signal<'CREATED' | 'FOLLOW_UP'>('CREATED');
  protected readonly assignedToIds = signal<string[]>([]);
  protected readonly customerTypeIds = signal<string[]>([]);
  protected readonly search = signal('');

  protected readonly userOptions = computed<MultiSelectOption[]>(() =>
    this.users().map((u) => ({ id: u.id, label: `${u.firstName} ${u.lastName}`.trim() })),
  );
  protected readonly customerTypeOptions = computed<MultiSelectOption[]>(() =>
    this.customerTypes().map((t) => ({ id: t.id, label: t.name })),
  );

  protected readonly savedFilters = signal<SavedDashboardFilter[]>([]);

  protected readonly kpis = computed(() => this.data()?.kpis ?? {});

  /** The tallest bar in the trend, so the others can be drawn relative to it. */
  protected readonly trendMax = computed(() => Math.max(1, ...(this.data()?.trend ?? []).map((t) => t.total)));
  protected readonly funnelMax = computed(() => Math.max(1, ...(this.data()?.funnel ?? []).map((f) => f.count)));
  protected readonly sourceMax = computed(() => Math.max(1, ...(this.data()?.sources ?? []).map((s) => s.count)));
  protected readonly temperatureTotal = computed(() =>
    Math.max(1, (this.data()?.temperatures ?? []).reduce((s, t) => s + t.count, 0)),
  );

  constructor() {
    this.masterService.list('territories', { pageSize: 100, isActive: true }).subscribe({
      next: (res) => { if (res.success) this.territories.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('customer-types', { pageSize: 100, isActive: true }).subscribe({
      next: (res) => { if (res.success) this.customerTypes.set(res.data.items); },
      error: () => undefined,
    });
    this.userService.list({ pageSize: 100, isActive: true }).subscribe({
      next: (res) => { if (res.success) this.users.set(res.data.items); },
      error: () => undefined,
    });
    this.loadSavedFilterList();
    this.load();
  }

  /** Turns a preset into a concrete from-date; the API takes dates, not presets. */
  private rangeStart(): string | undefined {
    const now = new Date();
    switch (this.range()) {
      case 'MONTH':
        return new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      case 'QUARTER':
        return new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1).toISOString();
      case 'YEAR':
        return new Date(now.getFullYear(), 0, 1).toISOString();
      default:
        return undefined;
    }
  }

  protected onFilterChange(): void {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    const params: Record<string, string> = {};
    const from = this.rangeStart();
    if (from) params['dateFrom'] = from;
    if (this.territoryId()) params['territoryId'] = this.territoryId();
    if (this.dateBasis() === 'FOLLOW_UP') params['dateBasis'] = this.dateBasis();
    if (this.assignedToIds().length) params['assignedToIds'] = this.assignedToIds().join(',');
    if (this.customerTypeIds().length) params['customerTypeIds'] = this.customerTypeIds().join(',');
    if (this.search().trim()) params['search'] = this.search().trim();

    this.api.get<CrmDashboard>('/crm/dashboard', params).subscribe({
      next: (res) => {
        if (res.success) {
          this.data.set(res.data);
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

  protected percent(value: number, max: number): number {
    return Math.round((value / max) * 100);
  }

  protected toPipeline(): void {
    void this.router.navigate(['/crm/pipeline']);
  }

  protected toReports(): void {
    void this.router.navigate(['/reports']);
  }

  /* ---------------------------- Drill-down ---------------------------- */

  /**
   * Navigates to Lead List carrying this dashboard's own active filters
   * (date range, Date Based On, territory, customer type, sales person,
   * search) plus whichever specific condition produced the number clicked —
   * the same merge Lead Dashboard's own drill-down uses, so the two screens
   * can never disagree about what a click means.
   *
   * Only the KPIs computed straight off the `leads` table (Total, Qualified,
   * the overdue-follow-ups banner) drill down from here. Open Pipeline,
   * Weighted and Won Value are opportunity-stage aggregates with no
   * equivalent Opportunity List wiring in this pass — deliberately left
   * un-clickable rather than sent to a list that would show the wrong rows.
   */
  private goToLeads(params: Record<string, string>): void {
    const filters: Record<string, string> = {};
    if (this.rangeStart()) filters['dateFrom'] = this.rangeStart()!.slice(0, 10);
    if (this.territoryId()) filters['territoryId'] = this.territoryId();
    if (this.dateBasis() === 'FOLLOW_UP') filters['dateBasis'] = this.dateBasis();
    if (this.assignedToIds().length) filters['assignedToIds'] = this.assignedToIds().join(',');
    if (this.customerTypeIds().length) filters['customerTypeIds'] = this.customerTypeIds().join(',');
    if (this.search().trim()) filters['search'] = this.search().trim();
    void this.router.navigate(['/leads'], { queryParams: { ...filters, ...params } });
  }

  protected goToLeadsTotal(): void {
    this.goToLeads({});
  }

  protected goToLeadsQualified(): void {
    this.goToLeads({ behaviour: 'QUALIFIED' });
  }

  protected goToLeadsOverdue(): void {
    this.goToLeads({ followUpFilter: 'overdue' });
  }

  /**
   * The Customer Type cards count Opportunities (unlike this dashboard's
   * other lead-scoped cards above), so their click goes to the Opportunity
   * list, not Lead List. None of this dashboard's other active filters carry
   * across: the Opportunity List has no UI field yet for territory, and its
   * only date filter (`closingFrom`/`closingTo`) is against
   * `expectedClosingDate`, a different field than this dashboard's own date
   * range (which scopes by `createdAt`) — passing it through would silently
   * narrow by the wrong date rather than reproduce the count that was
   * clicked.
   */
  protected goToOpportunitiesByCustomerCategory(customerCategory: CustomerCategory): void {
    void this.router.navigate(['/crm/opportunities'], { queryParams: { customerCategory } });
  }

  /* ------------------------------ Saved views ------------------------------ */

  private loadSavedFilterList(): void {
    this.savedFilterService.list('CRM_DASHBOARD').subscribe({
      next: (res) => { if (res.success) this.savedFilters.set(res.data); },
      error: () => undefined,
    });
  }

  protected saveCurrentFilter(): void {
    promptDialog(this.dialog, {
      title: 'Save this view',
      label: 'Name',
      message: 'The date range, territory, customer type, sales person and search currently applied are saved under this name.',
      confirmLabel: 'Save',
      maxLength: 150,
    }).subscribe((name) => {
      if (!name) return;
      const filters = {
        range: this.range(),
        territoryId: this.territoryId(),
        dateBasis: this.dateBasis(),
        assignedToIds: this.assignedToIds().join(','),
        customerTypeIds: this.customerTypeIds().join(','),
        search: this.search(),
      };
      this.savedFilterService.save('CRM_DASHBOARD', name, filters).subscribe({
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

  protected loadSavedFilter(saved: SavedDashboardFilter): void {
    const f = saved.filters as Record<string, string>;
    this.range.set(f['range'] ?? 'ALL');
    this.territoryId.set(f['territoryId'] ?? '');
    this.dateBasis.set(f['dateBasis'] === 'FOLLOW_UP' ? 'FOLLOW_UP' : 'CREATED');
    this.assignedToIds.set(f['assignedToIds'] ? f['assignedToIds'].split(',').filter(Boolean) : []);
    this.customerTypeIds.set(f['customerTypeIds'] ? f['customerTypeIds'].split(',').filter(Boolean) : []);
    this.search.set(f['search'] ?? '');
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
}
