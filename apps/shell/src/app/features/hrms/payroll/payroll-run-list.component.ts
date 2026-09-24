import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';
import { PERMISSIONS, type PayrollRunStatus } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type { PayrollRun } from '../models/payroll.models';
import { PayrollService } from '../services/payroll.service';

type LoadState = 'loading' | 'ready' | 'error';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const STATUS_CLASS: Record<PayrollRunStatus, string> = {
  DRAFT: 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
  CALCULATED: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  PENDING_APPROVAL: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  APPROVED: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  PAID: 'bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200',
  CANCELLED: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
};

/**
 * Payroll runs, one per month (spec §35).
 *
 * Opening a run computes nothing — it reserves the period. Everything that
 * matters happens on the run's own screen, where the validation issues are.
 */
@Component({
  selector: 'app-payroll-run-list',
  imports: [BreadcrumbComponent, DatePipe, FormsModule, MatIconModule, MatProgressSpinnerModule, MoneyPipe, RouterLink,],
  templateUrl: './payroll-run-list.component.html',
})
export class PayrollRunListComponent {
  private readonly service = inject(PayrollService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(PermissionService);
  private readonly dialog = inject(MatDialog);

  protected readonly months = MONTHS;
  protected readonly statusClass = (s: PayrollRunStatus) => STATUS_CLASS[s];

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly runs = signal<PayrollRun[]>([]);

  protected readonly newMonth = signal(new Date().getMonth() + 1);
  protected readonly newYear = signal(new Date().getFullYear());

  protected readonly canProcess = computed(() => this.permissions.has(PERMISSIONS.PAYROLL_PROCESS));
  protected readonly canConfigure = computed(() => this.permissions.has(PERMISSIONS.STATUTORY_VIEW));

  /** Runs that have been paid, so the year-to-date figures mean something. */
  protected readonly totals = computed(() => {
    const paid = this.runs().filter((r) => r.status === 'PAID');
    return {
      paidRuns: paid.length,
      netPaid: paid.reduce((sum, r) => sum + Number(r.netPayable), 0),
      open: this.runs().filter((r) => r.status !== 'PAID' && r.status !== 'CANCELLED').length,
    };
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
    return MONTHS[month - 1] ?? String(month);
  }

  protected errorCount(run: PayrollRun): number {
    return (run.validationIssues ?? []).filter((i) => i.severity === 'ERROR').length;
  }

  protected warningCount(run: PayrollRun): number {
    return (run.validationIssues ?? []).filter((i) => i.severity === 'WARNING').length;
  }

  protected open(run: PayrollRun): void {
    void this.router.navigate(['/hrms/payroll', run.id]);
  }

  protected createRun(): void {
    this.busy.set(true);
    this.service.createRun(Number(this.newYear()), Number(this.newMonth())).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) {
          this.toast.error(res.error.message);
          return;
        }
        this.toast.success(`${res.data.documentNumber} opened for ${this.monthName(res.data.month)} ${res.data.year}.`);
        void this.router.navigate(['/hrms/payroll', res.data.id]);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
