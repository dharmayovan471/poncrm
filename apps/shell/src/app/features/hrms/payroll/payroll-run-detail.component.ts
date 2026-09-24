import { DatePipe, LowerCasePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { PERMISSIONS, type PayrollRunStatus } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type { PayrollRunDetail, PayrollValidationIssue, Payslip } from '../models/payroll.models';
import { PayrollService } from '../services/payroll.service';
import { PayslipDialogComponent, type PayslipDialogData } from './payslip-dialog.component';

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
 * One payroll run (spec §36–37).
 *
 * The validation panel is the point of this screen. A run can be calculated as
 * often as you like — that is how you find out what is still wrong — but it
 * cannot be approved while an error stands, and the screen says which error and
 * about whom rather than refusing with a shrug.
 */
@Component({
  selector: 'app-payroll-run-detail',
  imports: [BreadcrumbComponent, DatePipe, LowerCasePipe, MatIconModule, MatProgressSpinnerModule, MoneyPipe],
  templateUrl: './payroll-run-detail.component.html',
})
export class PayrollRunDetailComponent {
  private readonly service = inject(PayrollService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(PermissionService);

  protected readonly id = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly statusClass = (s: PayrollRunStatus) => STATUS_CLASS[s];

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly run = signal<PayrollRunDetail | null>(null);

  protected readonly canProcess = computed(() => this.permissions.has(PERMISSIONS.PAYROLL_PROCESS));
  protected readonly canApprove = computed(() => this.permissions.has(PERMISSIONS.PAYROLL_APPROVE));
  protected readonly canPay = computed(() => this.permissions.has(PERMISSIONS.PAYROLL_LOCK));
  protected readonly canViewPayslip = computed(() => this.permissions.has(PERMISSIONS.PAYSLIP_VIEW));

  /** Once every payslip is published, Reopen and Publish both drop off the header — see `reopenRun`'s server-side guard for why. */
  protected readonly allPayslipsPublished = computed(() => {
    const slips = this.run()?.payslips ?? [];
    return slips.length > 0 && slips.every((s) => s.isPublished);
  });

  protected readonly issues = computed(() => this.run()?.validationIssues ?? []);
  protected readonly errors = computed(() => this.issues().filter((i) => i.severity === 'ERROR'));
  protected readonly warnings = computed(() => this.issues().filter((i) => i.severity === 'WARNING'));

  protected readonly status = computed(() => this.run()?.status ?? 'DRAFT');
  protected readonly isCalculated = computed(() => !!this.run()?.calculatedAt);
  protected readonly canRecalculate = computed(() => this.status() === 'DRAFT' || this.status() === 'CALCULATED');
  protected readonly canBeApproved = computed(() => this.isCalculated() && this.status() === 'CALCULATED' && this.errors().length === 0);

  protected readonly periodLabel = computed(() => {
    const run = this.run();
    return run ? `${MONTHS[run.month - 1]} ${run.year}` : '';
  });

  /** Employees who cannot be paid by transfer, which the advice will skip. */
  protected readonly withoutBank = computed(() => (this.run()?.payslips ?? []).filter((p) => !p.bankAccountNumber).length);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.service.run(this.id).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.run.set(res.data);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected issueLabel(issue: PayrollValidationIssue): string {
    return issue.employeeCode ? `${issue.employeeCode} — ${issue.message}` : issue.message;
  }

  protected minutesLabel(minutes: number): string {
    if (minutes <= 0) return '—';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
  }

  protected openPayslip(slip: Payslip): void {
    if (!this.canViewPayslip()) return;
    const data: PayslipDialogData = { payslipId: slip.id, period: this.periodLabel() };
    this.dialog.open(PayslipDialogComponent, { data, width: '780px', maxWidth: '96vw', autoFocus: false });
  }

  /* ------------------------------ actions ----------------------------- */

  protected calculate(): void {
    this.busy.set(true);
    this.service.calculate(this.id).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) {
          this.toast.error(res.error.message);
          return;
        }
        const errors = res.data.issues.filter((i) => i.severity === 'ERROR').length;
        this.toast.success(
          errors > 0
            ? `Calculated ${res.data.run.employeeCount} payslip(s). ${errors} issue(s) must be resolved before approval.`
            : `Calculated ${res.data.run.employeeCount} payslip(s) with nothing blocking approval.`,
        );
        this.load();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected approve(): void {
    const run = this.run();
    if (!run) return;
    confirmDialog(this.dialog, {
      title: `Approve ${run.documentNumber}`,
      message:
        this.warnings().length > 0
          ? `${this.warnings().length} warning(s) remain. Approving allocates payslip numbers and fixes these figures. Continue?`
          : 'Approving allocates payslip numbers and fixes the figures. The run can still be reopened until it is marked paid.',
      confirmLabel: 'Approve',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.approve(this.id, null).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${res.data.documentNumber} approved.`);
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected reopen(): void {
    const run = this.run();
    if (!run) return;
    confirmDialog(this.dialog, {
      title: `Reopen ${run.documentNumber}`,
      message: 'The run goes back to calculated so it can be recalculated. Payslip numbers already allocated are kept. This is recorded.',
      confirmLabel: 'Reopen',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.reopen(this.id).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${run.documentNumber} reopened.`);
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  /** Makes payslips visible to employees without marking the run financially paid — that's a distinct, later action via markPaid. */
  protected publish(): void {
    const run = this.run();
    if (!run) return;
    confirmDialog(this.dialog, {
      title: `Publish ${run.documentNumber} payslips`,
      message: `${run.employeeCount} employee(s) will be able to see their payslip immediately. This does not mark the run as paid.`,
      confirmLabel: 'Publish',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.publish(this.id).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${res.data.publishedCount} payslip(s) published.`);
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected markPaid(): void {
    const run = this.run();
    if (!run) return;
    confirmDialog(this.dialog, {
      title: `Mark ${run.documentNumber} paid`,
      message:
        `${run.netPayable} will be recorded as paid to ${run.employeeCount} employee(s), and their payslips become visible to them. ` +
        'A paid run cannot be reopened, recalculated or cancelled — a correction would have to go in a later period.',
      confirmLabel: 'Mark Paid',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.markPaid(this.id).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${run.documentNumber} marked paid and payslips published.`);
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected cancel(): void {
    const run = this.run();
    if (!run) return;
    confirmDialog(this.dialog, {
      title: `Cancel ${run.documentNumber}`,
      message: 'The run is cancelled and the month becomes free to open again. Its payslips are kept but no longer count.',
      confirmLabel: 'Cancel Run',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.cancelRun(this.id).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${run.documentNumber} cancelled.`);
          void this.router.navigate(['/hrms/payroll']);
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }
}
