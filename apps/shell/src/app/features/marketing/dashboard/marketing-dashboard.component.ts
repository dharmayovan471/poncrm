import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';

import { ApiService } from '../../../core/api/api.service';
import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { campaignStatusClass } from '../campaign-status.util';

interface MarketingDashboard {
  kpis: {
    totalCampaigns: number;
    activeCampaigns: number;
    audienceReached: number;
    leadsGenerated: number;
    convertedLeads: number;
    conversionRate: number;
    plannedBudget: string;
    actualSpend: string;
    revenue: string;
    costPerLead: string | null;
    roi: number | null;
  };
  trend: Array<{ month: string; campaigns: number; leads: number; spend: number }>;
  byChannel: Array<{ name: string; campaigns: number; leads: number; spend: number; costPerLead: number | null }>;
  byType: Array<{ name: string; campaigns: number; leads: number }>;
  byStatus: Array<{ status: string; count: number }>;
  topCampaigns: Array<{
    id: string; campaignNumber: string; campaignName: string;
    leads: number; spend: number; costPerLead: number | null;
  }>;
  responseFunnel: Array<{ stage: string; count: number }>;
  consent: Array<{ channel: string; optedOut: number }>;
  budgetAlerts: Array<{ id: string; campaignName: string; plannedBudget: number; spend: number; utilisation: number }>;
}

type LoadState = 'loading' | 'ready' | 'error';

const RANGES = [
  { code: 'ALL', label: 'All time' },
  { code: 'MONTH', label: 'This month' },
  { code: 'QUARTER', label: 'This quarter' },
  { code: 'YEAR', label: 'This year' },
] as const;

@Component({
  selector: 'app-marketing-dashboard',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './marketing-dashboard.component.html',
})
export class MarketingDashboardComponent {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  protected readonly ranges = RANGES;
  protected readonly range = signal<(typeof RANGES)[number]['code']>('ALL');

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly data = signal<MarketingDashboard | null>(null);

  protected readonly statusClass = campaignStatusClass;

  constructor() {
    this.load();
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  /** Bar height as a percentage of the largest value in the series. */
  protected percent(value: number, max: number): number {
    if (max <= 0) return 0;
    return Math.max(2, (value / max) * 100);
  }

  protected trendMax(): number {
    return Math.max(1, ...(this.data()?.trend ?? []).map((p) => p.leads));
  }

  protected channelMax(): number {
    return Math.max(1, ...(this.data()?.byChannel ?? []).map((c) => c.leads));
  }

  protected funnelMax(): number {
    return Math.max(1, ...(this.data()?.responseFunnel ?? []).map((f) => f.count));
  }

  /** How much of the planned budget is committed, across every campaign. */
  protected budgetPercent(): number {
    const d = this.data();
    if (!d) return 0;
    const planned = Number(d.kpis.plannedBudget);
    if (planned <= 0) return 0;
    return Math.round(Math.min(100, (Number(d.kpis.actualSpend) / planned) * 100) * 10) / 10;
  }

  protected openCampaign(id: string): void {
    void this.router.navigate(['/marketing/campaigns', id]);
  }

  protected toReports(): void {
    void this.router.navigate(['/reports']);
  }

  protected onRangeChange(): void {
    this.load();
  }

  /** Turns a preset into the concrete window the server expects. */
  private window(): { dateFrom?: string; dateTo?: string } {
    const now = new Date();
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    switch (this.range()) {
      case 'MONTH':
        return { dateFrom: iso(new Date(now.getFullYear(), now.getMonth(), 1)), dateTo: iso(now) };
      case 'QUARTER': {
        const q = Math.floor(now.getMonth() / 3) * 3;
        return { dateFrom: iso(new Date(now.getFullYear(), q, 1)), dateTo: iso(now) };
      }
      case 'YEAR':
        return { dateFrom: iso(new Date(now.getFullYear(), 0, 1)), dateTo: iso(now) };
      default:
        return {};
    }
  }

  private load(): void {
    this.state.set('loading');
    this.api.get<MarketingDashboard>('/marketing/dashboard', this.window()).subscribe({
      next: (res) => {
        if (res.success) {
          this.data.set(res.data);
          this.state.set('ready');
        } else {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }
}
