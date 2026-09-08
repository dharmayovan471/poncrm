import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { BrandLoaderComponent } from '../../../shared/components/brand-loader/brand-loader.component';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { AiDashboard } from '../models/ai.models';
import { AiService } from '../services/ai.service';

/**
 * AI Intelligence dashboard.
 *
 * Charts are hand-rolled inline SVG, matching `dashboard.component.ts` — this
 * app has no charting library and should not gain one for a single screen.
 *
 * The coverage banner is deliberately prominent: every figure below it is
 * computed only over records that have actually been scored, and on a fresh
 * tenant that is a small fraction of the book. Showing "average score 72"
 * without saying it covers 5 of 720 leads would be a lie of omission.
 */
@Component({
  selector: 'app-ai-dashboard',
  imports: [DatePipe, DecimalPipe, MatButtonModule, MatIconModule, MatTooltipModule, RouterLink, BreadcrumbComponent, BrandLoaderComponent],
  templateUrl: './ai-dashboard.component.html',
})
export class AiDashboardComponent {
  private readonly ai = inject(AiService);

  readonly data = signal<AiDashboard | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.ai.dashboard().subscribe({
      next: (res) => {
        if (res.success) this.data.set(res.data);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(extractApiError(err).message);
        this.loading.set(false);
      },
    });
  }

  /** Share of leads/opportunities carrying a live prediction, as a percentage. */
  readonly leadCoveragePct = computed(() => {
    const c = this.data()?.coverage;
    return c && c.leads > 0 ? Math.round((c.scoredLeads / c.leads) * 100) : 0;
  });
  readonly oppCoveragePct = computed(() => {
    const c = this.data()?.coverage;
    return c && c.opportunities > 0 ? Math.round((c.scoredOpportunities / c.opportunities) * 100) : 0;
  });

  /** The best score in the book, from the already-loaded top-leads list. */
  readonly highestLeadScore = computed(() => this.data()?.topLeads?.[0]?.score ?? null);

  /** True while most records are unscored — drives the "still scoring" notice. */
  readonly coverageIsPartial = computed(() => this.leadCoveragePct() < 90 || this.oppCoveragePct() < 90);

  /** Tallest bucket in a histogram, so bars can be scaled without a library. */
  maxCount(buckets: Array<{ count: number }> | undefined): number {
    return Math.max(1, ...(buckets ?? []).map((b) => b.count));
  }

  barHeight(count: number, buckets: Array<{ count: number }> | undefined): number {
    return Math.round((count / this.maxCount(buckets)) * 100);
  }

  readonly riskLevels: AiDashboard['topRisks'][number]['riskLevel'][] = ['UNKNOWN', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

  /**
   * The API keys this by band; the table wants ordered rows, best outlook first.
   * Bands the API omits are shown as zeros rather than skipped, so the table
   * always has the same three rows to read down.
   */
  readonly pipelineRows = computed(() => {
    const source = this.data()?.pipelineByConfidence ?? {};
    return (['HIGH', 'MEDIUM', 'AT_RISK'] as const).map((band) => ({
      band,
      deals: source[band]?.deals ?? 0,
      value: source[band]?.value ?? 0,
      weighted: source[band]?.weighted ?? 0,
    }));
  });

  riskCount(level: string): number {
    return this.data()?.riskBreakdown[level as 'LOW'] ?? 0;
  }

  /** Bar width relative to the busiest risk band, so the shape is readable at any volume. */
  riskBarWidth(level: string): number {
    const counts = this.riskLevels.map((l) => this.riskCount(l));
    const max = Math.max(1, ...counts);
    return Math.round((this.riskCount(level) / max) * 100);
  }

  riskColour(level: string): string {
    switch (level) {
      case 'UNKNOWN':
        return 'bg-slate-400';
      case 'CRITICAL':
        return 'bg-rose-500';
      case 'HIGH':
        return 'bg-orange-500';
      case 'MEDIUM':
        return 'bg-amber-400';
      default:
        return 'bg-emerald-500';
    }
  }

  riskChip(level: string): string {
    switch (level) {
      case 'UNKNOWN':
        return 'bg-slate-100 text-slate-700';
      case 'CRITICAL':
        return 'bg-rose-100 text-rose-800';
      case 'HIGH':
        return 'bg-orange-100 text-orange-800';
      case 'MEDIUM':
        return 'bg-amber-100 text-amber-800';
      default:
        return 'bg-emerald-100 text-emerald-800';
    }
  }

  bandLabel(band: string): string {
    return { HIGH: 'Likely to win', MEDIUM: 'Uncertain', AT_RISK: 'At risk' }[band] ?? band;
  }

  /** Plain-English gloss on a training gate result, for the model status strip. */
  modelStateLabel(m: AiDashboard['models'][number]): string {
    if (m.active) return `Trained model v${m.version}`;
    switch (m.lastRunResult) {
      case 'INSUFFICIENT_DATA':
        return 'Learning — not enough history yet';
      case 'BELOW_QUALITY_BAR':
        return 'Model rejected — no better than the rules';
      case 'SUSPECTED_LEAKAGE':
        return 'Model rejected — results looked unreliable';
      default:
        return 'Rules engine';
    }
  }

  modelStateChip(m: AiDashboard['models'][number]): string {
    if (m.active) return 'bg-emerald-100 text-emerald-800';
    if (m.lastRunResult === 'SUSPECTED_LEAKAGE' || m.lastRunResult === 'BELOW_QUALITY_BAR') return 'bg-amber-100 text-amber-800';
    return 'bg-slate-100 text-slate-700';
  }

  modelLabel(type: string): string {
    return type === 'LEAD_CONVERSION' ? 'Lead conversion' : 'Opportunity win';
  }
}
