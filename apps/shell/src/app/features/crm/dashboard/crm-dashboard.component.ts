import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';

import { ApiService } from '../../../core/api/api.service';
import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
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
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './crm-dashboard.component.html',
})
export class CrmDashboardComponent {
  private readonly api = inject(ApiService);
  private readonly masterService = inject(CrmMasterService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  protected readonly ranges = RANGES;
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly data = signal<CrmDashboard | null>(null);
  protected readonly territories = signal<CrmMasterRow[]>([]);

  protected readonly range = signal<string>('ALL');
  protected readonly territoryId = signal('');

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
}
