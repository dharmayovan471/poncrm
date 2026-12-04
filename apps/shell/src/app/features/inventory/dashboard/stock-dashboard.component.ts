import { Component, Injectable, computed, inject, signal } from '@angular/core';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { WorkflowPanelComponent } from '../../../shared/components/workflow-panel/workflow-panel.component';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import type { Observable } from 'rxjs';
import type { ApiResponse } from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import { extractApiError } from '../../../core/api/api-error.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { StockDashboardData } from '../../purchase/models/dashboard.models';
import type { Warehouse } from '../../purchase/models/purchase.models';
import { WarehouseService } from '../../purchase/services/purchase.service';

type LoadState = 'loading' | 'ready' | 'error';

@Injectable({ providedIn: 'root' })
export class StockDashboardService {
  private readonly api = inject(ApiService);
  load(filters: { warehouseId?: string }): Observable<ApiResponse<StockDashboardData>> {
    return this.api.get<StockDashboardData>('/inventory/dashboard', filters as ApiQueryParams);
  }
}

const DONUT_PALETTE = ['var(--app-accent)', 'var(--mat-sys-primary)', '#34d399', '#fbbf24', '#a78bfa', '#f472b6', '#60a5fa'];
const DONUT_CIRCUMFERENCE = 2 * Math.PI * 40;

@Component({
  selector: 'app-stock-dashboard',
  imports: [UnitPipe, WorkflowPanelComponent, RouterLink, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './stock-dashboard.component.html',
  styleUrl: './stock-dashboard.component.scss',
})
export class StockDashboardComponent {
  /** Until the module has any activity the panel shows a getting-started guide instead of empty charts. */
  protected readonly hasActivity = signal(true);
  private readonly dashboardService = inject(StockDashboardService);
  private readonly warehouseService = inject(WarehouseService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly data = signal<StockDashboardData | null>(null);
  protected readonly warehouses = signal<Warehouse[]>([]);
  protected readonly warehouseId = signal('');

  protected readonly categorySegments = computed(() => {
    const rows = this.data()?.byCategory ?? [];
    const total = rows.reduce((sum, r) => sum + r.value, 0);
    if (total === 0) return [];
    let cumulative = 0;
    return rows.map((row, i) => {
      const percent = (row.value / total) * 100;
      const length = (percent / 100) * DONUT_CIRCUMFERENCE;
      const offset = -((cumulative / 100) * DONUT_CIRCUMFERENCE);
      cumulative += percent;
      return {
        name: row.categoryName,
        value: row.value,
        percent: Math.round(percent),
        color: DONUT_PALETTE[i % DONUT_PALETTE.length]!,
        dashArray: `${length} ${DONUT_CIRCUMFERENCE - length}`,
        dashOffset: offset,
      };
    });
  });

  protected readonly categoryTotal = computed(() => (this.data()?.byCategory ?? []).reduce((s, r) => s + r.value, 0));
  protected readonly warehouseMax = computed(() => Math.max(1, ...(this.data()?.byWarehouse ?? []).map((r) => r.value)));

  /** Shared scale so in and out bars are visually comparable. */
  protected readonly movementMax = computed(() =>
    Math.max(1, ...(this.data()?.movementTrend ?? []).flatMap((p) => [p.inQuantity, p.outQuantity])),
  );

  protected readonly rankMax = computed(() =>
    Math.max(1, ...(this.data()?.ranking.fastMoving ?? []).map((r) => r.moved)),
  );

  constructor() {
    this.warehouseService.list({ pageSize: 100, isActive: true }).subscribe({
      next: (res) => {
        if (res.success) this.warehouses.set(res.data.items);
      },
      error: () => undefined,
    });
    this.load();
  }

  protected onWarehouseChange(value: string): void {
    this.warehouseId.set(value);
    this.load();
  }

  protected compact(value: number): string {
    if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
    if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
    return value.toFixed(0);
  }

  protected barWidth(value: number, max: number): string {
    return `${Math.max(2, Math.round((value / max) * 100))}%`;
  }

  protected barHeight(value: number): string {
    return `${Math.max(2, Math.round((value / this.movementMax()) * 100))}%`;
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  protected load(): void {
    this.state.set('loading');
    this.dashboardService.load({ warehouseId: this.warehouseId() || undefined }).subscribe({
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