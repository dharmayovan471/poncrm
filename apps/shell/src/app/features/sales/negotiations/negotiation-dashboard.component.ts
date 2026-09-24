import { Component, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import type { NegotiationDashboard } from '../models/sales.models';
import { NegotiationService } from '../services/sales.service';

type LoadState = 'loading' | 'ready' | 'error';

/** Same named ranges as the Sales Dashboard, so "This month" means the same thing on both screens. */
type RangeKey = 'ALL' | 'THIS_MONTH' | 'PREV_MONTH' | 'THIS_QUARTER' | 'FY';

/**
 * Negotiation Dashboard (spec §28) — how much price is being conceded, by whom, and to which customers.
 *
 * Two discount figures appear on this page and they are deliberately different statistics:
 * the headline is the unweighted mean of each settled deal's own discount, the trend is
 * value-weighted (concession ÷ opening value) per month. The template labels both.
 */
@Component({
  selector: 'app-negotiation-dashboard',
  imports: [RouterLink, MatIconModule, MatProgressSpinnerModule, StatusChipComponent, BreadcrumbComponent],
  templateUrl: './negotiation-dashboard.component.html',
  styleUrl: './negotiation-dashboard.component.scss',
})
export class NegotiationDashboardComponent {
  private readonly negotiationService = inject(NegotiationService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly data = signal<NegotiationDashboard | null>(null);
  protected readonly range = signal<RangeKey>('ALL');

  protected readonly ranges: Array<{ key: RangeKey; label: string }> = [
    { key: 'ALL', label: 'All time' },
    { key: 'THIS_MONTH', label: 'This month' },
    { key: 'PREV_MONTH', label: 'Previous month' },
    { key: 'THIS_QUARTER', label: 'This quarter' },
    { key: 'FY', label: 'Financial year' },
  ];

  /** Total concession given away — opening value the customer talked down. */
  protected readonly totalConcession = computed(() => {
    const s = this.data()?.summary;
    if (!s) return 0;
    return Math.max(0, s.openingValue - s.negotiatedValue);
  });

  protected readonly salespersonMax = computed(() => Math.max(1, ...(this.data()?.bySalesperson ?? []).map((r) => r.openingValue)));
  protected readonly customerMax = computed(() => Math.max(1, ...(this.data()?.byCustomer ?? []).map((r) => r.openingValue)));

  /** The trend chart scales on its own settled value, independent of the group bars. */
  protected readonly trendAxis = computed(() => {
    const max = Math.max(1, ...(this.data()?.discountTrend ?? []).map((t) => t.openingValue));
    const step = Math.ceil(max / 4) || 1;
    return [4, 3, 2, 1, 0].map((i) => step * i);
  });

  constructor() {
    this.load();
  }

  protected setRange(key: RangeKey): void {
    this.range.set(key);
    this.load();
  }

  protected retry(): void {
    this.load();
  }

  protected barWidth(value: number, max: number): string {
    return `${Math.max(2, Math.round((value / max) * 100))}%`;
  }

  protected barHeight(value: number): string {
    const axisMax = this.trendAxis()[0] || 1;
    return `${Math.max(2, Math.round((value / axisMax) * 100))}%`;
  }

  /** How much of an opening-value bar the settled figure fills — the empty head is the concession. */
  protected settledFill(settled: number, opening: number): string {
    return opening > 0 ? `${Math.max(0, Math.min(100, Math.round((settled / opening) * 100)))}%` : '0%';
  }

  protected compact(value: number): string {
    if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
    if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
    return value.toFixed(0);
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  /** Resolves the chosen named range into concrete dates — same date math as the Sales Dashboard. */
  private resolveRange(): { dateFrom?: string; dateTo?: string } {
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const now = new Date();

    switch (this.range()) {
      case 'THIS_MONTH':
        return { dateFrom: iso(new Date(now.getFullYear(), now.getMonth(), 1)), dateTo: iso(now) };
      case 'PREV_MONTH':
        return {
          dateFrom: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
          dateTo: iso(new Date(now.getFullYear(), now.getMonth(), 0)),
        };
      case 'THIS_QUARTER':
        return { dateFrom: iso(new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1)), dateTo: iso(now) };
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
    this.negotiationService.dashboard(this.resolveRange()).subscribe({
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
