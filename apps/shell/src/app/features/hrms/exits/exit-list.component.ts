import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { forkJoin, type Observable } from 'rxjs';
import { EXIT_STATUSES, PERMISSIONS, type ApiResponse, type ClearanceStatus, type ExitStatus, type FnfStatus } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type { ClearanceItem, EmployeeExit, ExitDetail } from '../models/exit.models';
import type { Employee } from '../models/employee.models';
import { EmployeeService } from '../services/employee.service';
import { HrExitService } from '../services/exit.service';
import { ClearanceDialogComponent, type ClearanceDialogData } from './clearance-dialog.component';
import { ExitDialogComponent, type ExitDialogData } from './exit-dialog.component';
import { SettlementDialogComponent, type SettlementDialogData } from './settlement-dialog.component';

type LoadState = 'loading' | 'ready' | 'error';

const EXIT_STATUS_CLASS: Record<ExitStatus, string> = {
  INITIATED: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  IN_CLEARANCE: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  CLEARED: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200',
  SETTLED: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  CANCELLED: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};

const CLEARANCE_STATUS_CLASS: Record<ClearanceStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  CLEARED: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  BLOCKED: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
};

const FNF_STATUS_CLASS: Record<FnfStatus, string> = {
  DRAFT: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
  APPROVED: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  PAID: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  CANCELLED: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};

/**
 * Exits and full-and-final settlements (spec §42–44).
 *
 * One screen, because the three things that happen to somebody leaving — the
 * dates, the clearance, and the money — only make sense next to each other.
 * The clearance list is what stops a settlement being paid while a department
 * is still owed something.
 */
@Component({
  selector: 'app-exit-list',
  imports: [
    BreadcrumbComponent,
    DatePipe,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressSpinnerModule,
    MoneyPipe,
    RouterLink,
  ],
  templateUrl: './exit-list.component.html',
})
export class ExitListComponent {
  private readonly service = inject(HrExitService);
  private readonly employeeService = inject(EmployeeService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(PermissionService);

  protected readonly exitStatuses = EXIT_STATUSES;
  protected readonly exitStatusClass = (s: ExitStatus) => EXIT_STATUS_CLASS[s];
  protected readonly clearanceStatusClass = (s: ClearanceStatus) => CLEARANCE_STATUS_CLASS[s];
  protected readonly fnfStatusClass = (s: FnfStatus) => FNF_STATUS_CLASS[s];

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly exits = signal<EmployeeExit[]>([]);
  protected readonly employees = signal<Employee[]>([]);
  protected readonly statusFilter = signal<ExitStatus | ''>('');

  /** The exit whose clearance and settlement are open. */
  protected readonly expandedId = signal<string | null>(null);
  protected readonly expanded = signal<ExitDetail | null>(null);
  protected readonly expanding = signal(false);

  protected readonly canManage = computed(() => this.permissions.has(PERMISSIONS.EXIT_MANAGE));
  protected readonly canProcess = computed(() => this.permissions.has(PERMISSIONS.FNF_PROCESS));
  protected readonly canApprove = computed(() => this.permissions.has(PERMISSIONS.FNF_APPROVE));

  protected readonly inClearance = computed(
    () => this.exits().filter((e) => e.status === 'INITIATED' || e.status === 'IN_CLEARANCE').length,
  );
  protected readonly awaitingSettlement = computed(() => this.exits().filter((e) => e.status === 'CLEARED').length);
  protected readonly settled = computed(() => this.exits().filter((e) => e.status === 'SETTLED').length);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    const status = this.statusFilter() || undefined;

    forkJoin({
      exits: this.service.exits(status ? { status } : {}),
      employees: this.employeeService.list({ pageSize: 100 }),
    }).subscribe({
      next: (res) => {
        if (res.exits.success) this.exits.set(res.exits.data.items);
        if (res.employees.success) this.employees.set(res.employees.data.items);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected setStatus(value: ExitStatus | ''): void {
    this.statusFilter.set(value);
    this.expandedId.set(null);
    this.load();
  }

  protected nameOf(r: { firstName: string; lastName: string | null }): string {
    return [r.firstName, r.lastName].filter(Boolean).join(' ');
  }

  /** Negative net: what is recovered outweighs what is owed, so the employee owes the company. */
  protected owes(amount: string | number): boolean {
    return Number(amount) < 0;
  }

  protected shortfallOf(exit: EmployeeExit): number {
    return Math.max(0, exit.noticeDaysRequired - exit.noticeDaysServed);
  }

  protected toggle(exit: EmployeeExit): void {
    if (this.expandedId() === exit.id) {
      this.expandedId.set(null);
      return;
    }
    this.expandedId.set(exit.id);
    this.refreshExpanded(exit.id);
  }

  private refreshExpanded(id: string): void {
    this.expanding.set(true);
    this.service.exit(id).subscribe({
      next: (res) => {
        this.expanding.set(false);
        if (res.success) this.expanded.set(res.data);
      },
      error: (err: unknown) => {
        this.expanding.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  /* -------------------------------- exits ------------------------------- */

  protected newExit(): void {
    const data: ExitDialogData = { employees: this.employees() };
    this.dialog
      .open(ExitDialogComponent, { data, width: '760px', maxWidth: '96vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: boolean) => {
        if (!saved) return;
        this.toast.success('Exit recorded. Clearance can begin.');
        this.load();
      });
  }

  protected cancelExit(exit: EmployeeExit): void {
    confirmDialog(this.dialog, {
      title: `Withdraw the exit for ${this.nameOf(exit)}`,
      message: 'The exit is cancelled and stays on record. The employee remains on the payroll.',
      confirmLabel: 'Withdraw',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.run(this.service.cancelExit(exit.id), 'Exit withdrawn.');
    });
  }

  /* ------------------------------ clearance ----------------------------- */

  protected decideClearance(item: ClearanceItem, status: 'CLEARED' | 'BLOCKED'): void {
    const exitId = this.expandedId();
    if (!exitId) return;
    const data: ClearanceDialogData = { exitId, item, status };
    this.dialog
      .open(ClearanceDialogComponent, { data, width: '560px', maxWidth: '95vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: boolean) => {
        if (!saved) return;
        this.toast.success(`${item.department} ${status === 'CLEARED' ? 'cleared' : 'blocked'}.`);
        this.refreshExpanded(exitId);
        this.load();
      });
  }

  /* ----------------------------- settlement ----------------------------- */

  protected openSettlement(): void {
    const exit = this.expanded();
    const row = this.exits().find((e) => e.id === exit?.id);
    if (!exit || !row) return;

    const data: SettlementDialogData = { exit, employeeName: this.nameOf(row), employeeCode: row.employeeCode };
    this.dialog
      .open(SettlementDialogComponent, { data, width: '1080px', maxWidth: '96vw', autoFocus: false })
      .afterClosed()
      .subscribe(() => {
        this.refreshExpanded(exit.id);
        this.load();
      });
  }

  protected approveSettlement(): void {
    const exit = this.expanded();
    const settlement = exit?.settlement;
    if (!exit || !settlement) return;

    confirmDialog(this.dialog, {
      title: `Approve ${settlement.documentNumber}`,
      message: `Freezes the settlement at ${settlement.netPayable}. It can be reopened until it is paid, but not edited.`,
      confirmLabel: 'Approve',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.run(this.service.approveSettlement(settlement.id, { remarks: null }), `${settlement.documentNumber} approved.`, exit.id);
    });
  }

  protected reopenSettlement(): void {
    const exit = this.expanded();
    const settlement = exit?.settlement;
    if (!exit || !settlement) return;
    this.run(this.service.reopenSettlement(settlement.id), `${settlement.documentNumber} reopened.`, exit.id);
  }

  protected paySettlement(): void {
    const exit = this.expanded();
    const settlement = exit?.settlement;
    if (!exit || !settlement) return;

    confirmDialog(this.dialog, {
      title: `Mark ${settlement.documentNumber} as paid`,
      message:
        'This closes out everything the settlement touched: the loans it recovers are repaid in full, the claims it pays are marked paid, ' +
        'and the employee moves to an exited status so payroll stops picking them up. There is no way back.',
      confirmLabel: 'Mark Paid',
    }).subscribe((confirmed) => {
      if (!confirmed) return;

      this.busy.set(true);
      this.service.paySettlement(settlement.id).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          if (res.data.exitedStatusApplied) {
            this.toast.success(`${settlement.documentNumber} paid. The employee is off the payroll.`);
          } else {
            // Worth saying out loud: without such a status the employee would
            // still be picked up by the next payroll run.
            this.toast.warning(
              `${settlement.documentNumber} paid, but no employment status is marked EXITED — set one up so payroll stops picking this employee up.`,
            );
          }
          this.refreshExpanded(exit.id);
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  /** One shape for every fire-and-reload action on this screen. */
  private run<T>(call: Observable<ApiResponse<T>>, message: string, refreshId?: string): void {
    this.busy.set(true);
    call.subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) {
          this.toast.error(res.error.message);
          return;
        }
        this.toast.success(message);
        if (refreshId) this.refreshExpanded(refreshId);
        this.load();
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }
}
