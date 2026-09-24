import { Component, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import type { PayrollRunStatus } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type { PayrollRun } from '../models/payroll.models';
import { PayrollService } from '../services/payroll.service';

type LoadState = 'loading' | 'ready' | 'error';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const STATUS_CLASS: Record<PayrollRunStatus, string> = {
  DRAFT: 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
  CALCULATED: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  PENDING_APPROVAL: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  APPROVED: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  PAID: 'bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200',
  CANCELLED: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
};

/**
 * Gross, net, deductions and employer cost across every payroll run (spec-adjacent to §38–39).
 *
 * No dedicated aggregate endpoint exists, and none is needed: every figure a
 * dashboard wants — gross/net/deductions/employer cost/status — is already
 * stored directly on each `payrollRuns` row, so this reads the one existing
 * `GET /hrms/payroll-runs` list and derives everything client-side. Mirrors
 * `hr-dashboard.component.ts`'s shape (KPI cards, a trend, a breakdown) so the
 * two HRMS dashboards read as one family rather than two different designs.
 */
@Component({
  selector: 'app-payroll-dashboard',
  imports: [BreadcrumbComponent, MatIconModule, MatProgressSpinnerModule, MoneyPipe, RouterLink],
  templateUrl: './payroll-dashboard.component.html',
})
export class PayrollDashboardComponent {
  private readonly service = inject(PayrollService);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly runs = signal<PayrollRun[]>([]);
  protected readonly statusClass = (s: PayrollRunStatus) => STATUS_CLASS[s];

  /** Newest first — the order every other payroll screen already uses. */
  protected readonly sortedRuns = computed(() =>
    [...this.runs()].sort((a, b) => (b.year - a.year) || (b.month - a.month)),
  );

  protected readonly latestRun = computed(() => this.sortedRuns()[0] ?? null);

  protected readonly ytdRuns = computed(() => {
    const currentYear = new Date().getFullYear();
    return this.runs().filter((r) => r.year === currentYear && r.status !== 'CANCELLED');
  });

  protected readonly ytdTotals = computed(() => {
    const rows = this.ytdRuns();
    return {
      gross: rows.reduce((sum, r) => sum + Number(r.grossEarnings), 0),
      deductions: rows.reduce((sum, r) => sum + Number(r.totalDeductions), 0),
      employerCost: rows.reduce((sum, r) => sum + Number(r.employerContributions), 0),
      net: rows.reduce((sum, r) => sum + Number(r.netPayable), 0),
      employees: rows.reduce((sum, r) => sum + r.employeeCount, 0),
    };
  });

  protected readonly pendingApprovalRuns = computed(
    () => this.runs().filter((r) => r.status === 'CALCULATED' || r.status === 'PENDING_APPROVAL'),
  );

  /** The last 6 runs in chronological order, oldest first, for the trend bars. */
  protected readonly trend = computed(() =>
    [...this.sortedRuns()]
      .slice(0, 6)
      .reverse()
      .map((r) => ({ run: r, label: `${MONTHS[r.month - 1] ?? r.month} ${String(r.year).slice(2)}`, net: Number(r.netPayable) })),
  );

  protected readonly trendMax = computed(() => Math.max(1, ...this.trend().map((t) => t.net)));

  private static readonly STATUS_LABELS: Record<PayrollRunStatus, string> = {
    DRAFT: 'Draft',
    CALCULATED: 'Calculated',
    PENDING_APPROVAL: 'Pending Approval',
    APPROVED: 'Approved',
    PAID: 'Paid',
    CANCELLED: 'Cancelled',
  };

  /** How many runs sit in each stage of the DRAFT → PAID ladder right now. */
  protected readonly statusBreakdown = computed(() => {
    const counts: Record<PayrollRunStatus, number> = { DRAFT: 0, CALCULATED: 0, PENDING_APPROVAL: 0, APPROVED: 0, PAID: 0, CANCELLED: 0 };
    for (const r of this.runs()) counts[r.status]++;
    return (Object.keys(counts) as PayrollRunStatus[]).map((status) => ({
      status,
      label: PayrollDashboardComponent.STATUS_LABELS[status],
      count: counts[status],
    }));
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.service.runs().subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.runs.set(res.data.items);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected monthName(month: number): string {
    return MONTH_NAMES[month - 1] ?? String(month);
  }

  protected barHeight(value: number): string {
    return `${Math.max(4, Math.round((value / this.trendMax()) * 100))}%`;
  }
}
