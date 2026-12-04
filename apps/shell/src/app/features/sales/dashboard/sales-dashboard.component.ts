import { DatePipe } from '@angular/common';
import { WorkflowPanelComponent } from '../../../shared/components/workflow-panel/workflow-panel.component';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { formatCompactMoney, formatQuantity } from '../../../shared/utils/money.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import type { Warehouse } from '../../purchase/models/purchase.models';
import { WarehouseService } from '../../purchase/services/purchase.service';
import type { Customer } from '../../crm/models/customer.models';
import { CustomerService } from '../../crm/services/customer.service';
import type { SalesDashboard } from '../models/sales.models';
import { SalesDashboardService } from '../services/sales.service';

type LoadState = 'loading' | 'ready' | 'error';

/** Named ranges offered by the spec's filter list, resolved to concrete dates client-side — identical mechanics to Purchase Dashboard's own RangeKey. */
type RangeKey = 'ALL' | 'TODAY' | 'THIS_WEEK' | 'THIS_MONTH' | 'PREV_MONTH' | 'FY';

const DONUT_PALETTE = ['var(--app-accent)', 'var(--mat-sys-primary)', '#34d399', '#fbbf24', '#a78bfa', '#f472b6', '#60a5fa'];
const DONUT_RADIUS = 40;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

@Component({
  selector: 'app-sales-dashboard',
  imports: [WorkflowPanelComponent, DatePipe, FormsModule, RouterLink, MatIconModule, MatProgressSpinnerModule, StatusChipComponent, BreadcrumbComponent,],
  templateUrl: './sales-dashboard.component.html',
  styleUrl: './sales-dashboard.component.scss',
})
export class SalesDashboardComponent {
  /** Until the module has any activity the panel shows a getting-started guide instead of empty charts. */
  protected readonly hasActivity = signal(true);
  private readonly dashboardService = inject(SalesDashboardService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly customerService = inject(CustomerService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly data = signal<SalesDashboard | null>(null);
  protected readonly range = signal<RangeKey>('ALL');
  protected readonly warehouseId = signal<string>('');
  protected readonly customerId = signal<string>('');
  protected readonly divisionId = signal<string>('');
  protected readonly salesTeamId = signal<string>('');

  protected readonly filtersOpen = signal(false);
  /** Explicit dates, set either directly or by picking a financial year. */
  protected readonly dateFrom = signal<string>('');
  protected readonly dateTo = signal<string>('');
  protected readonly financialYear = signal<string>('');

  /**
   * Sourced from the dashboard payload rather than a master list: divisions are
   * per-customer and teams live in a CRM master, and this way the dropdown only
   * ever offers values that actually have orders behind them.
   *
   * Held separately from `data()` so narrowing to one division does not then
   * shrink the list to that single option.
   */
  protected readonly divisions = signal<Array<{ id: string; divisionName: string }>>([]);
  protected readonly salesTeams = signal<Array<{ id: string; name: string }>>([]);

  /**
   * Indian financial years, April to March, newest first. A preset is just a
   * shortcut for the two dates — the server only ever sees dateFrom/dateTo.
   */
  protected readonly financialYears = (() => {
    const now = new Date();
    const currentStart = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return Array.from({ length: 4 }, (_, i) => {
      const start = currentStart - i;
      return { key: String(start), label: `FY ${start}-${String(start + 1).slice(2)}` };
    });
  })();

  protected readonly activeFilterCount = computed(
    () =>
      [this.customerId(), this.divisionId(), this.salesTeamId(), this.warehouseId(), this.dateFrom(), this.dateTo()].filter(
        Boolean,
      ).length,
  );

  protected onFinancialYearChange(value: string): void {
    this.financialYear.set(value);
    if (!value) {
      this.dateFrom.set('');
      this.dateTo.set('');
    } else {
      const start = Number(value);
      this.dateFrom.set(`${start}-04-01`);
      this.dateTo.set(`${start + 1}-03-31`);
    }
    // An explicit range and a named range would otherwise both claim to be in force.
    this.range.set('ALL');
    this.load();
  }

  protected onExplicitDate(which: 'from' | 'to', value: string): void {
    if (which === 'from') this.dateFrom.set(value);
    else this.dateTo.set(value);
    // Typing a date means the user no longer wants the FY preset's dates.
    this.financialYear.set('');
    this.range.set('ALL');
    this.load();
  }

  protected clearFilters(): void {
    this.customerId.set('');
    this.divisionId.set('');
    this.salesTeamId.set('');
    this.warehouseId.set('');
    this.dateFrom.set('');
    this.dateTo.set('');
    this.financialYear.set('');
    this.range.set('ALL');
    this.load();
  }

  protected readonly warehouses = signal<Warehouse[]>([]);
  protected readonly customers = signal<Customer[]>([]);

  protected readonly ranges: Array<{ key: RangeKey; label: string }> = [
    { key: 'ALL', label: 'All time' },
    { key: 'TODAY', label: 'Today' },
    { key: 'THIS_WEEK', label: 'This week' },
    { key: 'THIS_MONTH', label: 'This month' },
    { key: 'PREV_MONTH', label: 'Previous month' },
    { key: 'FY', label: 'Financial year' },
  ];

  /** Customer spend as a donut, largest first — identical math to Purchase Dashboard's supplier donut. */
  protected readonly customerSegments = computed(() => {
    const rows = this.data()?.byCustomer ?? [];
    const total = rows.reduce((sum, r) => sum + r.value, 0);
    if (total === 0) return [];
    let cumulative = 0;
    return rows.map((row, i) => {
      const percent = (row.value / total) * 100;
      const length = (percent / 100) * DONUT_CIRCUMFERENCE;
      const offset = -((cumulative / 100) * DONUT_CIRCUMFERENCE);
      cumulative += percent;
      return {
        name: row.customerName,
        value: row.value,
        percent: Math.round(percent),
        color: DONUT_PALETTE[i % DONUT_PALETTE.length]!,
        dashArray: `${length} ${DONUT_CIRCUMFERENCE - length}`,
        dashOffset: offset,
      };
    });
  });

  protected readonly customerTotal = computed(() => (this.data()?.byCustomer ?? []).reduce((s, r) => s + r.value, 0));

  protected readonly trendAxis = computed(() => {
    const max = Math.max(1, ...(this.data()?.trend ?? []).map((p) => p.value));
    const step = Math.ceil(max / 5) || 1;
    return [5, 4, 3, 2, 1, 0].map((i) => step * i);
  });

  protected readonly productMax = computed(() => Math.max(1, ...(this.data()?.byProduct ?? []).map((r) => r.value)));
  protected readonly warehouseMax = computed(() => Math.max(1, ...(this.data()?.byWarehouse ?? []).map((r) => r.value)));
  protected readonly divisionMax = computed(() => Math.max(1, ...(this.data()?.byDivision ?? []).map((r) => r.value)));
  protected readonly teamMax = computed(() => Math.max(1, ...(this.data()?.teamPerformance ?? []).map((r) => r.value)));
  /** Funnel bars scale to the widest stage, which is not always the first — quotations can outnumber proposals. */
  protected readonly pipelineMax = computed(() => Math.max(1, ...(this.data()?.commercialPipeline.stages ?? []).map((s) => s.value)));
  protected readonly agingMax = computed(() => {
    const a = this.data()?.paymentAging.aging;
    if (!a) return 1;
    return Math.max(1, a.current, a.d0to30, a.d31to60, a.d61to90, a.d90plus);
  });

  constructor() {
    forkJoin({
      warehouses: this.warehouseService.list({ pageSize: 100, isActive: true }),
      customers: this.customerService.list({ pageSize: 100 }),
    }).subscribe(({ warehouses, customers }) => {
      if (warehouses.success) this.warehouses.set(warehouses.data.items);
      if (customers.success) this.customers.set(customers.data.items);
    });
    this.load();
  }

  protected setRange(key: RangeKey): void {
    this.range.set(key);
    // A named range supersedes explicit dates; leaving both set made the
    // segmented control look active while the dates actually won.
    this.dateFrom.set('');
    this.dateTo.set('');
    this.financialYear.set('');
    this.load();
  }

  protected onFilterChange(): void {
    this.load();
  }

  protected retry(): void {
    this.load();
  }

  protected barHeight(value: number): string {
    const axisMax = this.trendAxis()[0] || 1;
    return `${Math.max(2, Math.round((value / axisMax) * 100))}%`;
  }

  protected barWidth(value: number, max: number): string {
    return `${Math.max(2, Math.round((value / max) * 100))}%`;
  }

  protected capPercent(value: number): number {
    return Math.max(0, Math.min(100, value));
  }

  /**
   * Delegates to the shared formatter. This used to be a local K/M helper, so
   * the same figure read ₹1.29 L on the CRM dashboard and 129.4K here.
   */
  protected compact(value: number): string {
    return formatCompactMoney(value);
  }

  /** Fulfilment figures are counts of goods, not money — they must not carry a ₹. */
  protected quantity(value: number): string {
    return formatQuantity(value, '0');
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  /** Client-side only — serializes already-loaded data, no server round trip. Mirrors MD Dashboard's exportCsv(). */
  protected exportCsv(): void {
    const d = this.data();
    if (!d) return;
    const lines: string[] = [];
    lines.push('Sales Dashboard Export');
    lines.push('');
    lines.push('Summary');
    for (const [key, value] of Object.entries(d.summary)) lines.push(`${key},${value}`);
    lines.push('');
    lines.push('Monthly Trend');
    lines.push('Month,Value,Orders');
    for (const row of d.trend) lines.push(`${row.month},${row.value},${row.orders}`);
    lines.push('');
    lines.push('Top Customers');
    lines.push('Customer,Value,Orders');
    for (const row of d.byCustomer) lines.push(`"${row.customerName}",${row.value},${row.orders}`);
    lines.push('');
    lines.push('Recent Orders');
    lines.push('Order #,Date,Customer,Total,Status');
    for (const row of d.recentOrders) lines.push(`${row.orderNumber},${row.orderDate},"${row.customerName}",${row.grandTotal},${row.status}`);

    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sales-dashboard-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /** Explicit dates, when set, take precedence over the named range. */
  private effectiveRange(): { dateFrom?: string; dateTo?: string } {
    if (this.dateFrom() || this.dateTo()) {
      return { dateFrom: this.dateFrom() || undefined, dateTo: this.dateTo() || undefined };
    }
    return this.resolveRange();
  }

  /** Resolves the chosen named range into concrete dates — identical to Purchase Dashboard's resolveRange(). */
  private resolveRange(): { dateFrom?: string; dateTo?: string } {
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const now = new Date();

    switch (this.range()) {
      case 'TODAY':
        return { dateFrom: iso(now), dateTo: iso(now) };
      case 'THIS_WEEK': {
        const start = new Date(now);
        start.setDate(now.getDate() - ((now.getDay() + 6) % 7));
        return { dateFrom: iso(start), dateTo: iso(now) };
      }
      case 'THIS_MONTH': {
        const start = new Date(now.getFullYear(), now.getMonth(), 1);
        return { dateFrom: iso(start), dateTo: iso(now) };
      }
      case 'PREV_MONTH': {
        const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const end = new Date(now.getFullYear(), now.getMonth(), 0);
        return { dateFrom: iso(start), dateTo: iso(end) };
      }
      case 'FY': {
        const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
        return { dateFrom: `${year}-04-01`, dateTo: iso(now) };
      }
      default:
        return {};
    }
  }

  protected load(): void {
    this.state.set('loading');
    this.dashboardService
      .get({
        ...this.effectiveRange(),
        warehouseId: this.warehouseId() || undefined,
        customerId: this.customerId() || undefined,
        divisionId: this.divisionId() || undefined,
        salesTeamId: this.salesTeamId() || undefined,
      })
      .subscribe({
        next: (res) => {
          if (res.success) {
            this.data.set(res.data);
            // Only refresh the option lists while nothing is narrowing them.
            if (this.activeFilterCount() === 0) {
              this.divisions.set(res.data.byDivision.map((d) => ({ id: d.divisionId, divisionName: d.divisionName })));
              this.salesTeams.set(res.data.teamPerformance.map((t) => ({ id: t.teamId, name: t.teamName })));
            }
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
}
