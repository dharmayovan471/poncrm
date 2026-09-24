import { Component, inject, signal } from '@angular/core';
import { DecimalPipe, KeyValuePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../core/api/api-error.util';
import { PermissionService } from '../../core/auth/permission.service';
import { ToastService } from '../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../shared/components/breadcrumb/breadcrumb.component';
import { CrmMasterService } from '../crm/services/crm-master.service';
import type { CrmMasterRow } from '../crm/models/crm-master.models';
import { WarehouseService } from '../purchase/services/purchase.service';
import type { Warehouse } from '../purchase/models/purchase.models';
import type { TenantUserListItem } from '../settings/models/tenant-user.models';
import { TenantUserService } from '../settings/services/tenant-user.service';
import type { MdAlert, MdDashboard, MdDashboardFilters } from './models/md-dashboard.models';
import { MdDashboardService } from './services/md-dashboard.service';

type LoadState = 'loading' | 'ready' | 'error';

const RANGE_PRESETS = [
  { code: 'TODAY', label: 'Today' },
  { code: 'YESTERDAY', label: 'Yesterday' },
  { code: 'THIS_WEEK', label: 'This Week' },
  { code: 'THIS_MONTH', label: 'This Month' },
  { code: 'PREV_MONTH', label: 'Previous Month' },
  { code: 'THIS_QUARTER', label: 'This Quarter' },
  { code: 'THIS_FY', label: 'Current Financial Year' },
  { code: 'PREV_FY', label: 'Previous Financial Year' },
  { code: 'ALL', label: 'All Time' },
  { code: 'CUSTOM', label: 'Custom Range' },
] as const;
type RangeCode = (typeof RANGE_PRESETS)[number]['code'];

@Component({
  selector: 'app-md-dashboard',
  imports: [FormsModule, DecimalPipe, KeyValuePipe, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent,],
  templateUrl: './md-dashboard.component.html',
})
export class MdDashboardComponent {
  private readonly dashboardService = inject(MdDashboardService);
  private readonly masterService = inject(CrmMasterService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly userService = inject(TenantUserService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly data = signal<MdDashboard | null>(null);
  protected readonly lastUpdated = signal<Date | null>(null);
  protected readonly refreshing = signal(false);

  protected readonly rangePresets = RANGE_PRESETS;
  protected readonly range = signal<RangeCode>('THIS_FY');
  protected readonly customFrom = signal('');
  protected readonly customTo = signal('');
  protected readonly warehouseId = signal('');
  protected readonly salesTeamId = signal('');
  protected readonly assignedTo = signal('');

  protected readonly warehouses = signal<Warehouse[]>([]);
  protected readonly salesTeams = signal<CrmMasterRow[]>([]);
  protected readonly users = signal<TenantUserListItem[]>([]);

  constructor() {
    // Each filter option is loaded only when the viewer actually holds the
    // right its own endpoint requires — otherwise this is the same "permanent
    // 403 on every page load" mistake fixed earlier for the notification
    // bell: a filter dropdown is not worth a failed request on every visit
    // for someone who was never going to see data behind it anyway.
    if (this.permissions.has(PERMISSIONS.WAREHOUSE_VIEW)) {
      this.warehouseService.list({ pageSize: 100, isActive: true }).subscribe({
        next: (res) => { if (res.success) this.warehouses.set(res.data.items); },
        error: () => undefined,
      });
    }
    if (this.permissions.has(PERMISSIONS.CRM_MASTER_VIEW)) {
      this.masterService.list('sales-teams', { pageSize: 100, isActive: true }).subscribe({
        next: (res) => { if (res.success) this.salesTeams.set(res.data.items); },
        error: () => undefined,
      });
    }
    if (this.permissions.has(PERMISSIONS.USER_VIEW)) {
      this.userService.list({ pageSize: 100, isActive: true }).subscribe({
        next: (res) => { if (res.success) this.users.set(res.data.items); },
        error: () => undefined,
      });
    }

    this.load();
  }

  protected can(module: 'crm' | 'marketing' | 'purchase' | 'inventory'): boolean {
    const d = this.data();
    if (!d) return false;
    const panel = d[module] as { restricted?: boolean } | undefined;
    return !!panel && panel.restricted === false;
  }

  /** Handles both `SNAKE_CASE` enum values and the `camelCase` keys `notAvailable` uses — the CSS applies the visual casing, this only needs to insert the missing spaces. */
  protected label(value: string): string {
    return value.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  }

  protected day(iso: string | null | undefined): string {
    return iso ? iso.slice(0, 10) : '—';
  }

  protected time(iso: Date | null): string {
    if (!iso) return '—';
    return iso.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  protected severityClass(severity: MdAlert['severity']): string {
    return (
      {
        CRITICAL: 'bg-red-50 text-red-700 border-red-500 dark:bg-red-900/30 dark:text-red-300',
        WARNING: 'bg-amber-50 text-amber-700 border-amber-500 dark:bg-amber-900/30 dark:text-amber-300',
        INFO: 'bg-blue-50 text-blue-700 border-blue-500 dark:bg-blue-900/30 dark:text-blue-300',
      }[severity]
    );
  }

  protected severityIcon(severity: MdAlert['severity']): string {
    return { CRITICAL: 'error', WARNING: 'warning', INFO: 'info' }[severity];
  }

  protected alertCount(d: MdDashboard, severity: MdAlert['severity']): number {
    return d.alerts.filter((a) => a.severity === severity).length;
  }

  protected hasOverdue(value: string): boolean {
    return Number(value) > 0;
  }

  protected healthColour(status: string): string {
    return (
      {
        Excellent: 'text-green-600 dark:text-green-400',
        Healthy: 'text-[var(--app-accent)]',
        Attention: 'text-amber-600 dark:text-amber-400',
        Critical: 'text-red-600 dark:text-red-400',
      }[status] ?? 'text-gray-500'
    );
  }

  /** Bar height as a percentage of the largest value in a series, floored so a zero month is still visible as a hairline. */
  protected percent(value: number, max: number): number {
    if (max <= 0) return 0;
    return Math.max(2, (value / max) * 100);
  }

  protected trendMax(): number {
    const rows = this.data()?.revenueTrend.currentFy ?? [];
    return Math.max(1, ...rows.map((m) => Math.max(m.revenue, m.purchase)));
  }

  protected navigateTo(route: string): void {
    void this.router.navigate([route]);
  }

  protected onFilterChange(): void {
    this.load();
  }

  protected refresh(): void {
    this.refreshing.set(true);
    this.load(() => this.refreshing.set(false));
  }

  /** Resolves the selected preset (or custom range) into concrete ISO dates. */
  private resolveRange(): { dateFrom?: string; dateTo?: string } {
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const now = new Date();

    switch (this.range()) {
      case 'TODAY':
        return { dateFrom: iso(now), dateTo: iso(now) };
      case 'YESTERDAY': {
        const y = new Date(now.getTime() - 86_400_000);
        return { dateFrom: iso(y), dateTo: iso(y) };
      }
      case 'THIS_WEEK': {
        const start = new Date(now);
        start.setDate(now.getDate() - now.getDay());
        return { dateFrom: iso(start), dateTo: iso(now) };
      }
      case 'THIS_MONTH':
        return { dateFrom: iso(new Date(now.getFullYear(), now.getMonth(), 1)), dateTo: iso(now) };
      case 'PREV_MONTH': {
        const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const end = new Date(now.getFullYear(), now.getMonth(), 0);
        return { dateFrom: iso(start), dateTo: iso(end) };
      }
      case 'THIS_QUARTER': {
        const q = Math.floor(now.getMonth() / 3) * 3;
        return { dateFrom: iso(new Date(now.getFullYear(), q, 1)), dateTo: iso(now) };
      }
      case 'THIS_FY': {
        const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
        return { dateFrom: iso(new Date(fyStartYear, 3, 1)), dateTo: iso(now) };
      }
      case 'PREV_FY': {
        const fyStartYear = (now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1) - 1;
        return { dateFrom: iso(new Date(fyStartYear, 3, 1)), dateTo: iso(new Date(fyStartYear + 1, 2, 31)) };
      }
      case 'CUSTOM':
        return { dateFrom: this.customFrom() || undefined, dateTo: this.customTo() || undefined };
      default:
        return {};
    }
  }

  private load(onDone?: () => void): void {
    const range = this.resolveRange();
    const filters: MdDashboardFilters = {
      ...range,
      warehouseId: this.warehouseId() || undefined,
      salesTeamId: this.salesTeamId() || undefined,
      assignedTo: this.assignedTo() || undefined,
    };

    this.dashboardService.get(filters).subscribe({
      next: (res) => {
        onDone?.();
        if (res.success) {
          this.data.set(res.data);
          this.lastUpdated.set(new Date());
          this.state.set('ready');
        } else {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        onDone?.();
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  /** A same-origin browser print, styled by the page's own print stylesheet — the honest version of "Export PDF" this system can actually provide without a server-side renderer. */
  protected print(): void {
    window.print();
  }

  /** A CSV of the headline figures — this is a computed rollup, not a paginated list, so it is built client-side from what is already on screen rather than round-tripping to a report endpoint. */
  protected exportCsv(): void {
    const d = this.data();
    if (!d) return;

    const rows: Array<[string, string]> = [
      ['Generated At', d.generatedAt],
      ['Financial Year', d.fyLabel],
      ['Revenue (Total)', d.executiveKpis.revenue.total],
      ['Revenue (Previous Period)', d.executiveKpis.revenue.previousPeriod],
      ['Revenue Growth %', String(d.executiveKpis.revenue.growthPercent ?? 'n/a')],
      ['Deals Won', String(d.executiveKpis.revenue.dealsWon)],
      ['Sales Pipeline Value', d.salesPerformance.kpis.pipelineValue],
      ['Sales Conversion %', String(d.salesPerformance.kpis.conversionRate)],
      ['Purchase Total', d.executiveKpis.purchase?.total ?? 'restricted'],
      ['Supplier Outstanding', d.executiveKpis.purchase?.supplierOutstanding ?? 'restricted'],
      ['Stock Value', d.executiveKpis.inventory?.stockValue ?? 'restricted'],
      ['Low Stock Count', String(d.executiveKpis.inventory?.lowStockCount ?? 'restricted')],
      ['Payables Total', d.payables.total ?? 'restricted'],
      ['Payables Overdue', d.payables.overdue ?? 'restricted'],
      ['Business Health Score', String(d.businessHealth.score)],
      ['Business Health Status', d.businessHealth.status],
      ['Critical Alerts', String(d.alerts.filter((a) => a.severity === 'CRITICAL').length)],
      ['Warning Alerts', String(d.alerts.filter((a) => a.severity === 'WARNING').length)],
    ];

    const csv = rows.map(([k, v]) => `"${k.replace(/"/g, '""')}","${String(v).replace(/"/g, '""')}"`).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `md-dashboard-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
}
