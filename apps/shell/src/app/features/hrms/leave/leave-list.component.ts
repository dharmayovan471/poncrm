import { DatePipe, LowerCasePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTabsModule } from '@angular/material/tabs';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { HR_REQUEST_STATUSES, PERMISSIONS, type HrRequestStatus } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { MasterRow } from '../../settings/setup-master/models/setup-master.models';
import { MasterRegistryService } from '../../settings/setup-master/services/master-registry.service';
import type { Employee } from '../models/employee.models';
import type { AccrualRun, CarryForwardRun, LeaveBalance, LeaveLedgerRow, LeavePolicy, LeaveRequest, LeaveType } from '../models/leave.models';
import { EmployeeService } from '../services/employee.service';
import { LeaveService } from '../services/leave.service';
import { LeaveApplyDialogComponent, type LeaveApplyDialogData } from './leave-apply-dialog.component';
import { LeaveTypeDialogComponent, type LeaveTypeDialogData } from './leave-type-dialog.component';
import { LeaveDecideDialogComponent, type LeaveDecideDialogData } from './leave-decide-dialog.component';
import { LeavePolicyDialogComponent, type LeavePolicyDialogData } from './leave-policy-dialog.component';

type LoadState = 'loading' | 'ready' | 'error';

const STATUS_CLASS: Record<HrRequestStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  APPROVED: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  REJECTED: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  CANCELLED: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Leave, in one place (spec §32–34).
 *
 * Four tabs: the approval queue, the balances those approvals spend, the
 * policies that govern both, and the accrual runs that credit them. They are
 * one screen because a question about a balance is almost always a question
 * about a request, a policy, or an accrual that did or did not happen.
 */
@Component({
  selector: 'app-leave-list',
  imports: [BreadcrumbComponent,
    DatePipe,
    LowerCasePipe,
    FormsModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTabsModule,
    RouterLink,],
  templateUrl: './leave-list.component.html',
})
export class LeaveListComponent {
  private readonly service = inject(LeaveService);
  private readonly employeeService = inject(EmployeeService);
  private readonly masterService = inject(MasterRegistryService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(PermissionService);

  protected readonly statuses = HR_REQUEST_STATUSES;
  protected readonly statusClass = (s: HrRequestStatus) => STATUS_CLASS[s];
  protected readonly months = MONTHS;

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly requests = signal<LeaveRequest[]>([]);
  protected readonly balances = signal<LeaveBalance[]>([]);
  protected readonly types = signal<LeaveType[]>([]);
  protected readonly runs = signal<AccrualRun[]>([]);
  protected readonly carryForwardRuns = signal<CarryForwardRun[]>([]);
  protected readonly employees = signal<Employee[]>([]);
  protected readonly policies = signal<LeavePolicy[]>([]);
  protected readonly employeeCategories = signal<MasterRow[]>([]);
  protected readonly grades = signal<MasterRow[]>([]);

  protected readonly statusFilter = signal<HrRequestStatus | ''>('PENDING');
  protected readonly year = signal(new Date().getFullYear());

  /** The ledger for whichever employee's balance is expanded. */
  protected readonly ledgerFor = signal<string | null>(null);
  protected readonly ledger = signal<LeaveLedgerRow[]>([]);
  protected readonly ledgerLoading = signal(false);

  protected readonly accrualMonth = signal(new Date().getMonth() + 1);
  protected readonly accrualYear = signal(new Date().getFullYear());
  protected readonly carryForwardYear = signal(new Date().getFullYear() - 1);

  protected readonly canApply = computed(() => this.permissions.has(PERMISSIONS.LEAVE_APPLY));
  protected readonly canApprove = computed(() => this.permissions.has(PERMISSIONS.LEAVE_APPROVE));
  protected readonly canManagePolicy = computed(() => this.permissions.has(PERMISSIONS.LEAVE_POLICY_MANAGE));
  protected readonly canAdjust = computed(() => this.permissions.has(PERMISSIONS.LEAVE_BALANCE_ADJUST));

  /** The table shows this — the year's requests narrowed to whatever status is selected. KPI cards below read the unfiltered `requests()` so a status filter never skews the totals they show. */
  protected readonly filteredRequests = computed(() => {
    const status = this.statusFilter();
    return status ? this.requests().filter((r) => r.status === status) : this.requests();
  });

  protected readonly pendingCount = computed(() => this.requests().filter((r) => r.status === 'PENDING').length);
  protected readonly rejectedCount = computed(() => this.requests().filter((r) => r.status === 'REJECTED').length);
  /** Available/Used summed across every balance row currently loaded (the selected year, every employee/leave type this viewer can see). */
  protected readonly availableTotal = computed(() => this.balances().reduce((sum, b) => sum + Number(b.available), 0));
  protected readonly usedTotal = computed(() => this.balances().reduce((sum, b) => sum + Number(b.taken), 0));
  /** LOP is modeled as a leave type with `isPaid: false` (§32's own convention) — no separate LOP table to sum. */
  protected readonly lopTotal = computed(() =>
    this.requests()
      .filter((r) => !r.isPaid && r.status === 'APPROVED')
      .reduce((sum, r) => sum + Number(r.totalDays), 0),
  );

  /** Balances grouped by employee, so each person is one block rather than N rows. */
  protected readonly balancesByEmployee = computed(() => {
    const grouped = new Map<string, { employeeId: string; employeeCode: string; name: string; rows: LeaveBalance[] }>();
    for (const b of this.balances()) {
      let entry = grouped.get(b.employeeId);
      if (!entry) {
        entry = {
          employeeId: b.employeeId,
          employeeCode: b.employeeCode,
          name: [b.firstName, b.lastName].filter(Boolean).join(' '),
          rows: [],
        };
        grouped.set(b.employeeId, entry);
      }
      entry.rows.push(b);
    }
    return [...grouped.values()];
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');

    forkJoin({
      // Unfiltered — the status dropdown narrows the table client-side (`filteredRequests`) so the KPI cards above it always reflect the whole year, not just the selected status.
      requests: this.service.requests({ pageSize: 200 }),
      balances: this.service.balances({ year: this.year() }),
      types: this.service.types(true),
      runs: this.service.accrualRuns(),
      carryForwardRuns: this.service.carryForwardRuns(),
      employees: this.employeeService.list({ pageSize: 100 }),
      policies: this.service.policies(),
      employeeCategories: this.masterService.list('employee-categories', { pageSize: 100, isActive: true }),
      grades: this.masterService.list('grades', { pageSize: 100, isActive: true }),
    }).subscribe({
      next: (res) => {
        if (res.requests.success) this.requests.set(res.requests.data.items);
        if (res.balances.success) this.balances.set(res.balances.data.items);
        if (res.types.success) this.types.set(res.types.data.items);
        if (res.runs.success) this.runs.set(res.runs.data.items);
        if (res.carryForwardRuns.success) this.carryForwardRuns.set(res.carryForwardRuns.data.items);
        if (res.employees.success) this.employees.set(res.employees.data.items);
        if (res.policies.success) this.policies.set(res.policies.data.items);
        if (res.employeeCategories.success) this.employeeCategories.set(res.employeeCategories.data.items);
        if (res.grades.success) this.grades.set(res.grades.data.items);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected setStatus(value: HrRequestStatus | ''): void {
    // Purely a client-side narrowing of the already-loaded year's requests (see `filteredRequests`) — no reload needed.
    this.statusFilter.set(value);
  }

  protected setYear(value: number): void {
    this.year.set(Number(value));
    this.ledgerFor.set(null);
    this.load();
  }

  protected nameOf(r: { firstName: string; lastName: string | null }): string {
    return [r.firstName, r.lastName].filter(Boolean).join(' ');
  }

  protected monthName(month: number): string {
    return MONTHS[month - 1] ?? String(month);
  }

  /* ------------------------------ ledger ------------------------------ */

  protected toggleLedger(employeeId: string): void {
    if (this.ledgerFor() === employeeId) {
      this.ledgerFor.set(null);
      return;
    }
    this.ledgerFor.set(employeeId);
    this.ledgerLoading.set(true);
    this.service.ledger(employeeId, this.year()).subscribe({
      next: (res) => {
        this.ledgerLoading.set(false);
        if (res.success) this.ledger.set(res.data.items);
      },
      error: (err: unknown) => {
        this.ledgerLoading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  /* ------------------------------ actions ----------------------------- */

  protected apply(): void {
    const data: LeaveApplyDialogData = {
      employees: this.employees(),
      leaveTypes: this.types().filter((t) => t.isActive),
    };
    this.dialog
      .open(LeaveApplyDialogComponent, { data, width: '760px', maxWidth: '96vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: boolean) => {
        if (!saved) return;
        this.toast.success('Leave applied for and sent for approval.');
        this.load();
      });
  }

  protected decide(request: LeaveRequest, decision: 'APPROVED' | 'REJECTED'): void {
    const data: LeaveDecideDialogData = { request, decision };
    this.dialog
      .open(LeaveDecideDialogComponent, { data, width: '560px', maxWidth: '95vw', autoFocus: false })
      .afterClosed()
      .subscribe((done?: boolean) => {
        if (!done) return;
        this.toast.success(`${request.documentNumber} ${decision === 'APPROVED' ? 'approved' : 'rejected'}.`);
        this.load();
      });
  }

  protected withdraw(request: LeaveRequest): void {
    confirmDialog(this.dialog, {
      title: `Withdraw ${request.documentNumber}`,
      message: `The ${request.totalDays} day(s) held against the balance are released. The request stays on record as cancelled.`,
      confirmLabel: 'Withdraw',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.cancel(request.id).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${request.documentNumber} withdrawn.`);
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected openType(type: LeaveType | null): void {
    const data: LeaveTypeDialogData = { type };
    this.dialog
      .open(LeaveTypeDialogComponent, { data, width: '760px', maxWidth: '96vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: boolean) => {
        if (!saved) return;
        this.toast.success(type ? 'Leave type updated.' : 'Leave type created.');
        this.load();
      });
  }

  protected openPolicy(policy: LeavePolicy | null): void {
    const data: LeavePolicyDialogData = {
      policy,
      leaveTypes: this.types().filter((t) => t.isActive),
      employeeCategories: this.employeeCategories(),
      grades: this.grades(),
    };
    this.dialog
      .open(LeavePolicyDialogComponent, { data, width: '640px', maxWidth: '96vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: boolean) => {
        if (!saved) return;
        this.toast.success(policy ? 'Leave policy updated.' : 'Leave policy created.');
        this.load();
      });
  }

  protected removePolicy(policy: LeavePolicy): void {
    confirmDialog(this.dialog, { title: 'Remove leave policy', message: `Remove "${policy.name}"?`, confirmLabel: 'Remove', danger: true }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.service.deletePolicy(policy.id).subscribe({
        next: (res) => {
          if (res.success) { this.toast.success('Removed.'); this.load(); }
          else this.toast.error(res.error.message);
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  protected categoryName(id: string | null): string {
    return id ? this.employeeCategories().find((c) => c.id === id)?.name ?? '—' : 'Every category';
  }
  protected gradeName(id: string | null): string {
    return id ? this.grades().find((g) => g.id === id)?.name ?? '—' : 'Every grade';
  }

  protected runAccrual(): void {
    const month = Number(this.accrualMonth());
    const year = Number(this.accrualYear());
    confirmDialog(this.dialog, {
      title: `Credit accrual for ${this.monthName(month)} ${year}`,
      message:
        'Credits one month of entitlement to every employee the policy covers. A month can only be run once — this cannot be undone except by adjusting balances individually.',
      confirmLabel: 'Run Accrual',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.runAccrual({ year, month }).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(
            `${res.data.daysCredited} day(s) credited to ${res.data.employeesCredited} employee(s) for ${this.monthName(month)} ${year}.`,
          );
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected runCarryForwardYear(): void {
    const fromYear = Number(this.carryForwardYear());
    confirmDialog(this.dialog, {
      title: `Close out ${fromYear}`,
      message: `Every balance's available days carry into ${fromYear + 1}'s opening balance, capped per leave type — anything past the cap lapses. This cannot be undone; a year can only be closed once.`,
      confirmLabel: 'Close Out Year',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.runCarryForward({ fromYear }).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${res.data.daysCarried} day(s) carried forward, ${res.data.daysLapsed} lapsed, for ${res.data.employeesProcessed} employee(s).`);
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
