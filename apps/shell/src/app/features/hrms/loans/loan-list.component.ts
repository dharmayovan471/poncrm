import { DatePipe, LowerCasePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTabsModule } from '@angular/material/tabs';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { LOAN_STATUSES, PERMISSIONS, REIMBURSEMENT_STATUSES, type LoanStatus, type ReimbursementStatus } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type { Employee } from '../models/employee.models';
import type { EmployeeLoan, LoanDetail, ReimbursementClaim } from '../models/loan.models';
import { EmployeeService } from '../services/employee.service';
import { HrLoanService } from '../services/hr-loan.service';
import { LoanDialogComponent, type LoanDialogData } from './loan-dialog.component';
import { ReimbursementDialogComponent, type ReimbursementDialogData } from './reimbursement-dialog.component';
import { RepaymentDialogComponent, type RepaymentDialogData } from './repayment-dialog.component';

type LoadState = 'loading' | 'ready' | 'error';

const LOAN_STATUS_CLASS: Record<LoanStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  APPROVED: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  DISBURSED: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  CLOSED: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
  REJECTED: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  CANCELLED: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};

const CLAIM_STATUS_CLASS: Record<ReimbursementStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  APPROVED: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  PAID: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  REJECTED: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  CANCELLED: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Loans, advances and expense claims (spec §40–41).
 *
 * Two tabs on one screen because both end up in the same place — the payroll
 * run — and whoever reviews one usually reviews the other in the same sitting.
 */
@Component({
  selector: 'app-loan-list',
  imports: [
    BreadcrumbComponent,
    DatePipe,
    LowerCasePipe,
    FormsModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTabsModule,
    MoneyPipe,
    RouterLink,
  ],
  templateUrl: './loan-list.component.html',
})
export class LoanListComponent {
  private readonly service = inject(HrLoanService);
  private readonly employeeService = inject(EmployeeService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(PermissionService);

  protected readonly loanStatuses = LOAN_STATUSES;
  protected readonly claimStatuses = REIMBURSEMENT_STATUSES;
  protected readonly loanStatusClass = (s: LoanStatus) => LOAN_STATUS_CLASS[s];
  protected readonly claimStatusClass = (s: ReimbursementStatus) => CLAIM_STATUS_CLASS[s];

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly loans = signal<EmployeeLoan[]>([]);
  protected readonly claims = signal<ReimbursementClaim[]>([]);
  protected readonly employees = signal<Employee[]>([]);

  protected readonly loanStatusFilter = signal<LoanStatus | ''>('');
  protected readonly claimStatusFilter = signal<ReimbursementStatus | ''>('PENDING');

  /** The loan whose repayment trail is open. */
  protected readonly expandedLoanId = signal<string | null>(null);
  protected readonly expandedLoan = signal<LoanDetail | null>(null);
  protected readonly expanding = signal(false);

  protected readonly canManageLoans = computed(() => this.permissions.has(PERMISSIONS.LOAN_MANAGE));
  protected readonly canApproveLoans = computed(() => this.permissions.has(PERMISSIONS.LOAN_APPROVE));
  protected readonly canCreateClaims = computed(() => this.permissions.has(PERMISSIONS.REIMBURSEMENT_CREATE));
  protected readonly canApproveClaims = computed(() => this.permissions.has(PERMISSIONS.REIMBURSEMENT_APPROVE));

  protected readonly pendingLoans = computed(() => this.loans().filter((l) => l.status === 'PENDING').length);
  protected readonly pendingClaims = computed(() => this.claims().filter((c) => c.status === 'PENDING').length);

  /** What the company currently has out on loan, and what payroll will recover. */
  protected readonly loanTotals = computed(() => {
    const live = this.loans().filter((l) => l.status === 'DISBURSED');
    return {
      live: live.length,
      outstanding: live.reduce((sum, l) => sum + Number(l.outstandingPrincipal), 0),
      monthlyRecovery: live.reduce((sum, l) => sum + Math.min(Number(l.emiAmount), Number(l.outstandingPrincipal)), 0),
    };
  });

  protected readonly claimTotals = computed(() => {
    const approved = this.claims().filter((c) => c.status === 'APPROVED');
    return {
      awaitingPayment: approved.length,
      amount: approved.reduce((sum, c) => sum + Number(c.approvedAmount ?? 0), 0),
    };
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    const loanStatus = this.loanStatusFilter() || undefined;
    const claimStatus = this.claimStatusFilter() || undefined;

    forkJoin({
      loans: this.service.loans(loanStatus ? { status: loanStatus } : {}),
      claims: this.service.reimbursements(claimStatus ? { status: claimStatus } : {}),
      employees: this.employeeService.list({ pageSize: 100 }),
    }).subscribe({
      next: (res) => {
        if (res.loans.success) this.loans.set(res.loans.data.items);
        if (res.claims.success) this.claims.set(res.claims.data.items);
        if (res.employees.success) this.employees.set(res.employees.data.items);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected setLoanStatus(value: LoanStatus | ''): void {
    this.loanStatusFilter.set(value);
    this.expandedLoanId.set(null);
    this.load();
  }

  protected setClaimStatus(value: ReimbursementStatus | ''): void {
    this.claimStatusFilter.set(value);
    this.load();
  }

  protected nameOf(r: { firstName: string; lastName: string | null }): string {
    return [r.firstName, r.lastName].filter(Boolean).join(' ');
  }

  /** "from Dec 2026", or blank when recovery starts immediately. */
  protected recoveryFrom(loan: EmployeeLoan): string {
    if (loan.firstDeductionMonth === null || loan.firstDeductionYear === null) return '';
    return `${MONTHS[loan.firstDeductionMonth - 1]} ${loan.firstDeductionYear}`;
  }

  protected progressPercent(loan: EmployeeLoan): number {
    const principal = Number(loan.principalAmount);
    if (principal <= 0) return 0;
    const repaid = principal - Number(loan.outstandingPrincipal);
    return Math.round(Math.min(100, Math.max(0, (repaid / principal) * 100)));
  }

  /* ------------------------------ loans ------------------------------- */

  protected toggleLoan(loan: EmployeeLoan): void {
    if (this.expandedLoanId() === loan.id) {
      this.expandedLoanId.set(null);
      return;
    }
    this.expandedLoanId.set(loan.id);
    this.expanding.set(true);
    this.service.loan(loan.id).subscribe({
      next: (res) => {
        this.expanding.set(false);
        if (res.success) this.expandedLoan.set(res.data);
      },
      error: (err: unknown) => {
        this.expanding.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected newLoan(): void {
    const data: LoanDialogData = { employees: this.employees() };
    this.dialog
      .open(LoanDialogComponent, { data, width: '780px', maxWidth: '96vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: boolean) => {
        if (!saved) return;
        this.toast.success('Loan raised and sent for approval.');
        this.load();
      });
  }

  protected decideLoan(loan: EmployeeLoan, decision: 'APPROVED' | 'REJECTED'): void {
    confirmDialog(this.dialog, {
      title: `${decision === 'APPROVED' ? 'Approve' : 'Reject'} ${loan.documentNumber}`,
      message:
        decision === 'APPROVED'
          ? `Approving commits to lending ${loan.principalAmount}. Nothing is recovered until the loan is marked as disbursed.`
          : 'The loan is rejected and stays on record. Nothing is lent.',
      confirmLabel: decision === 'APPROVED' ? 'Approve' : 'Reject',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.decideLoan(loan.id, { decision, decisionRemarks: null }).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${loan.documentNumber} ${decision === 'APPROVED' ? 'approved' : 'rejected'}.`);
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected disburse(loan: EmployeeLoan): void {
    confirmDialog(this.dialog, {
      title: `Disburse ${loan.documentNumber}`,
      message: `Records that ${loan.principalAmount} has been paid out. Recovery starts with the ${this.recoveryFrom(loan)} payroll run.`,
      confirmLabel: 'Mark Disbursed',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.disburse(loan.id, { disbursedDate: new Date().toLocaleDateString('en-CA') }).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${loan.documentNumber} disbursed.`);
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected recordRepayment(loan: EmployeeLoan): void {
    const data: RepaymentDialogData = { loan };
    this.dialog
      .open(RepaymentDialogComponent, { data, width: '560px', maxWidth: '95vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: boolean) => {
        if (!saved) return;
        this.toast.success(`Repayment recorded against ${loan.documentNumber}.`);
        this.expandedLoanId.set(null);
        this.load();
      });
  }

  /* -------------------------- reimbursements -------------------------- */

  protected newClaim(): void {
    const data: ReimbursementDialogData = { employees: this.employees(), claim: null };
    this.dialog
      .open(ReimbursementDialogComponent, { data, width: '680px', maxWidth: '96vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: boolean) => {
        if (!saved) return;
        this.toast.success('Claim submitted for approval.');
        this.load();
      });
  }

  protected decideClaim(claim: ReimbursementClaim, decision: 'APPROVED' | 'REJECTED'): void {
    const data: ReimbursementDialogData = { employees: this.employees(), claim, decision };
    this.dialog
      .open(ReimbursementDialogComponent, { data, width: '680px', maxWidth: '96vw', autoFocus: false })
      .afterClosed()
      .subscribe((done?: boolean) => {
        if (!done) return;
        this.toast.success(`${claim.documentNumber} ${decision === 'APPROVED' ? 'approved' : 'rejected'}.`);
        this.load();
      });
  }

  protected withdrawClaim(claim: ReimbursementClaim): void {
    confirmDialog(this.dialog, {
      title: `Withdraw ${claim.documentNumber}`,
      message: 'The claim is withdrawn and stays on record as cancelled. Nothing is paid.',
      confirmLabel: 'Withdraw',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.cancelReimbursement(claim.id).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${claim.documentNumber} withdrawn.`);
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }
}
