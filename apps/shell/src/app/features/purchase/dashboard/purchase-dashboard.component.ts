import { Component, computed, inject, signal } from '@angular/core';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { WorkflowPanelComponent } from '../../../shared/components/workflow-panel/workflow-panel.component';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import type { Observable } from 'rxjs';
import type { ApiResponse } from '@pon/shared';
import { Injectable } from '@angular/core';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import { extractApiError } from '../../../core/api/api-error.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { PurchaseDashboardData } from '../models/dashboard.models';

type LoadState = 'loading' | 'ready' | 'error';

@Injectable({ providedIn: 'root' })
export class PurchaseDashboardService {
  private readonly api = inject(ApiService);
  load(filters: { dateFrom?: string; dateTo?: string; warehouseId?: string }): Observable<ApiResponse<PurchaseDashboardData>> {
    return this.api.get<PurchaseDashboardData>('/purchase/dashboard', filters as ApiQueryParams);
  }
}

/** Named ranges offered by the spec's filter list, resolved to concrete dates client-side. */
type RangeKey = 'ALL' | 'TODAY' | 'THIS_WEEK' | 'THIS_MONTH' | 'PREV_MONTH' | 'FY';

const DONUT_PALETTE = ['var(--app-accent)', 'var(--mat-sys-primary)', '#34d399', '#fbbf24', '#a78bfa', '#f472b6', '#60a5fa'];
const DONUT_RADIUS = 40;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

@Component({
  selector: 'app-purchase-dashboard',
  imports: [UnitPipe, WorkflowPanelComponent, RouterLink, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './purchase-dashboard.component.html',
  styleUrl: './purchase-dashboard.component.scss',
})
export class PurchaseDashboardComponent {
  /** Until the module has any activity the panel shows a getting-started guide instead of empty charts. */
  protected readonly hasActivity = signal(true);
  private readonly dashboardService = inject(PurchaseDashboardService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly data = signal<PurchaseDashboardData | null>(null);
  protected readonly range = signal<RangeKey>('ALL');

  protected readonly ranges: Array<{ key: RangeKey; label: string }> = [
    { key: 'ALL', label: 'All time' },
    { key: 'TODAY', label: 'Today' },
    { key: 'THIS_WEEK', label: 'This week' },
    { key: 'THIS_MONTH', label: 'This month' },
    { key: 'PREV_MONTH', label: 'Previous month' },
    { key: 'FY', label: 'Financial year' },
  ];

  /** Supplier spend as a donut, largest first. */
  protected readonly supplierSegments = computed(() => {
    const rows = this.data()?.bySupplier ?? [];
    const total = rows.reduce((sum, r) => sum + r.value, 0);
    if (total === 0) return [];
    let cumulative = 0;
    return rows.map((row, i) => {
      const percent = (row.value / total) * 100;
      const length = (percent / 100) * DONUT_CIRCUMFERENCE;
      const offset = -((cumulative / 100) * DONUT_CIRCUMFERENCE);
      cumulative += percent;
      return {
        name: row.supplierName,
        value: row.value,
        percent: Math.round(percent),
        color: DONUT_PALETTE[i % DONUT_PALETTE.length]!,
        dashArray: `${length} ${DONUT_CIRCUMFERENCE - length}`,
        dashOffset: offset,
      };
    });
  });

  protected readonly supplierTotal = computed(() => (this.data()?.bySupplier ?? []).reduce((s, r) => s + r.value, 0));

  /** Y-axis steps for the monthly trend chart. */
  protected readonly trendAxis = computed(() => {
    const max = Math.max(1, ...(this.data()?.trend ?? []).map((p) => p.value));
    const step = Math.ceil(max / 5) || 1;
    return [5, 4, 3, 2, 1, 0].map((i) => step * i);
  });

  protected readonly categoryMax = computed(() => Math.max(1, ...(this.data()?.byCategory ?? []).map((r) => r.value)));
  protected readonly warehouseMax = computed(() => Math.max(1, ...(this.data()?.byWarehouse ?? []).map((r) => r.value)));
  protected readonly productMax = computed(() => Math.max(1, ...(this.data()?.byProduct ?? []).map((r) => r.value)));
  protected readonly returnMax = computed(() => Math.max(1, ...(this.data()?.returnTrend ?? []).map((r) => r.value)));

  constructor() {
    this.load();
  }

  protected setRange(key: RangeKey): void {
    this.range.set(key);
    this.load();
  }

  protected barHeight(value: number): string {
    const axisMax = this.trendAxis()[0] || 1;
    return `${Math.max(2, Math.round((value / axisMax) * 100))}%`;
  }

  protected barWidth(value: number, max: number): string {
    return `${Math.max(2, Math.round((value / max) * 100))}%`;
  }

  protected compact(value: number): string {
    if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
    if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
    return value.toFixed(0);
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  /** Resolves the chosen named range into concrete dates. */
  private resolveRange(): { dateFrom?: string; dateTo?: string } {
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const now = new Date();

    switch (this.range()) {
      case 'TODAY':
        return { dateFrom: iso(now), dateTo: iso(now) };
      case 'THIS_WEEK': {
        const start = new Date(now);
        // Monday-based week.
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
        // April–March, the Indian financial year.
        const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
        return { dateFrom: `${year}-04-01`, dateTo: iso(now) };
      }
      default:
        return {};
    }
  }

  protected load(): void {
    this.state.set('loading');
    this.dashboardService.load(this.resolveRange()).subscribe({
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
}