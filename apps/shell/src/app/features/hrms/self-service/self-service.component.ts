import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTabsModule } from '@angular/material/tabs';
import { forkJoin } from 'rxjs';
import type { AttendanceStatus, HrRequestStatus, ReimbursementStatus } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type {
  SelfAttendance,
  SelfLeave,
  SelfLeaveRequest,
  SelfLeaveType,
  SelfMoney,
  SelfPayslip,
  SelfProfile,
  SelfShift,
} from '../models/self-service.models';
import { SelfServiceService } from '../services/self-service.service';
import { ApplyLeaveDialogComponent, type ApplyLeaveDialogData } from './apply-leave-dialog.component';
import { SelfClaimDialogComponent } from './self-claim-dialog.component';
import { SelfPayslipDialogComponent, type SelfPayslipDialogData } from './self-payslip-dialog.component';

type LoadState = 'loading' | 'ready' | 'error';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const DAY_CLASS: Record<AttendanceStatus, string> = {
  NOT_MARKED: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400',
  PRESENT: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  HALF_DAY: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  ABSENT: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  WEEKLY_OFF: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400',
  HOLIDAY: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200',
  ON_LEAVE: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  ON_OD: 'bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200',
};

const REQUEST_CLASS: Record<HrRequestStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  APPROVED: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  REJECTED: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  CANCELLED: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};

const CLAIM_CLASS: Record<ReimbursementStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  APPROVED: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  PAID: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  REJECTED: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  CANCELLED: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};

/**
 * Employee self-service (spec §45).
 *
 * Everything on this screen is the signed-in employee's own — the API it reads
 * takes no employee id at all, so there is nothing here that could show
 * somebody else's figures.
 */
@Component({
  selector: 'app-self-service',
  imports: [
    BreadcrumbComponent,
    DatePipe,
    FormsModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTabsModule,
    MoneyPipe,
  ],
  templateUrl: './self-service.component.html',
})
export class SelfServiceComponent {
  private readonly service = inject(SelfServiceService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);

  protected readonly months = MONTHS;
  protected readonly dayClass = (s: AttendanceStatus) => DAY_CLASS[s];
  protected readonly requestClass = (s: HrRequestStatus) => REQUEST_CLASS[s];
  protected readonly claimClass = (s: ReimbursementStatus) => CLAIM_CLASS[s];

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly profile = signal<SelfProfile | null>(null);
  protected readonly shift = signal<SelfShift | null>(null);
  protected readonly leave = signal<SelfLeave | null>(null);
  protected readonly leaveTypes = signal<SelfLeaveType[]>([]);
  protected readonly payslips = signal<SelfPayslip[]>([]);
  protected readonly money = signal<SelfMoney | null>(null);

  protected readonly attendance = signal<SelfAttendance | null>(null);
  protected readonly attendanceLoading = signal(false);
  protected readonly year = signal(new Date().getFullYear());
  protected readonly month = signal(new Date().getMonth() + 1);

  protected readonly fullName = computed(() => {
    const p = this.profile();
    return p ? [p.firstName, p.lastName].filter(Boolean).join(' ') : '';
  });

  /** Balances worth showing: a type with nothing in it is noise on this screen. */
  protected readonly liveBalances = computed(() =>
    (this.leave()?.balances ?? []).filter((b) => b.available > 0 || Number(b.taken) > 0 || Number(b.reserved) > 0),
  );

  protected readonly pendingLeave = computed(() => (this.leave()?.requests ?? []).filter((r) => r.status === 'PENDING').length);

  protected readonly latestPayslip = computed(() => this.payslips()[0] ?? null);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    const year = new Date().getFullYear();

    forkJoin({
      profile: this.service.profile(),
      shift: this.service.shift(),
      leave: this.service.leave(year),
      leaveTypes: this.service.leaveTypes(),
      payslips: this.service.payslips(),
      money: this.service.money(),
    }).subscribe({
      next: (res) => {
        if (res.profile.success) this.profile.set(res.profile.data);
        if (res.shift.success) this.shift.set(res.shift.data);
        if (res.leave.success) this.leave.set(res.leave.data);
        if (res.leaveTypes.success) this.leaveTypes.set(res.leaveTypes.data);
        if (res.payslips.success) this.payslips.set(res.payslips.data);
        if (res.money.success) this.money.set(res.money.data);
        this.state.set('ready');
        this.loadAttendance();
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  private reloadLeave(): void {
    this.service.leave(this.leave()?.year ?? new Date().getFullYear()).subscribe({
      next: (res) => {
        if (res.success) this.leave.set(res.data);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  private reloadMoney(): void {
    this.service.money().subscribe({
      next: (res) => {
        if (res.success) this.money.set(res.data);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  /* ------------------------------ attendance ---------------------------- */

  protected loadAttendance(): void {
    this.attendanceLoading.set(true);
    this.service.attendance(this.year(), this.month()).subscribe({
      next: (res) => {
        this.attendanceLoading.set(false);
        if (res.success) this.attendance.set(res.data);
      },
      error: (err: unknown) => {
        this.attendanceLoading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected setMonth(value: number): void {
    this.month.set(Number(value));
    this.loadAttendance();
  }

  protected setYear(value: number): void {
    this.year.set(Number(value));
    this.loadAttendance();
  }

  /** "8h 30m", or a dash when nothing was worked. */
  protected hours(minutes: number | null): string {
    if (!minutes) return '—';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  }

  protected time(value: string | null): string {
    if (!value) return '—';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  protected periodLabel(p: SelfPayslip): string {
    return `${MONTHS[p.month - 1]} ${p.year}`;
  }

  /* --------------------------------- leave ------------------------------ */

  protected applyLeave(): void {
    const data: ApplyLeaveDialogData = { leaveTypes: this.leaveTypes(), balances: this.leave()?.balances ?? [] };
    this.dialog
      .open(ApplyLeaveDialogComponent, { data, width: '760px', maxWidth: '96vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: boolean) => {
        if (!saved) return;
        this.toast.success('Leave applied for. The days are held until it is decided.');
        this.reloadLeave();
      });
  }

  protected withdrawLeave(request: SelfLeaveRequest): void {
    confirmDialog(this.dialog, {
      title: `Withdraw ${request.documentNumber}`,
      message: `The request is withdrawn and the ${request.totalDays} day(s) it is holding go back to your balance.`,
      confirmLabel: 'Withdraw',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.withdrawLeave(request.id).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${request.documentNumber} withdrawn.`);
          this.reloadLeave();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  /* ------------------------------- payslips ----------------------------- */

  protected openPayslip(payslip: SelfPayslip): void {
    const data: SelfPayslipDialogData = { payslipId: payslip.id, periodLabel: this.periodLabel(payslip) };
    this.dialog.open(SelfPayslipDialogComponent, { data, width: '840px', maxWidth: '96vw', autoFocus: false });
  }

  /* --------------------------------- money ------------------------------ */

  protected raiseClaim(): void {
    this.dialog
      .open(SelfClaimDialogComponent, { width: '640px', maxWidth: '95vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: boolean) => {
        if (!saved) return;
        this.toast.success('Claim submitted. It pays through a payroll run once approved.');
        this.reloadMoney();
      });
  }

  protected withdrawClaim(claim: { id: string; documentNumber: string }): void {
    confirmDialog(this.dialog, {
      title: `Withdraw ${claim.documentNumber}`,
      message: 'The claim is withdrawn and stays on record as cancelled. Nothing is paid.',
      confirmLabel: 'Withdraw',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.withdrawClaim(claim.id).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${claim.documentNumber} withdrawn.`);
          this.reloadMoney();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }
}
