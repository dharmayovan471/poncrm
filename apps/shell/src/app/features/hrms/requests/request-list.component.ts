import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTabsModule } from '@angular/material/tabs';
import { RouterLink } from '@angular/router';
import { forkJoin, type Observable } from 'rxjs';
import { HR_REQUEST_STATUSES, PERMISSIONS, type ApiResponse, type HrRequestStatus } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { Employee } from '../models/employee.models';
import type { OnDutyRequest, OvertimeClaim, OvertimeType, PermissionRequest } from '../models/request.models';
import { EmployeeService } from '../services/employee.service';
import { HrRequestService } from '../services/hr-request.service';
import { DecideDialogComponent, type DecideDialogData } from './decide-dialog.component';
import { RequestDialogComponent, type RequestDialogData, type RequestKind } from './request-dialog.component';
import { OvertimeTypeDialogComponent, type OvertimeTypeDialogData } from './overtime-type-dialog.component';

type LoadState = 'loading' | 'ready' | 'error';

const STATUS_CLASS: Record<HrRequestStatus, string> = {
  PENDING: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  APPROVED: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  REJECTED: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  CANCELLED: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};

/**
 * On duty, permission and overtime in one place (spec §28).
 *
 * Three tabs rather than three screens, because in practice they are worked
 * through together: whoever clears the pending queue in the morning clears all
 * three. A fourth tab holds the overtime rates, since a claim is meaningless
 * until a rate exists and the two are set up in the same sitting.
 */
@Component({
  selector: 'app-request-list',
  imports: [
    BreadcrumbComponent,
    DatePipe,
    FormsModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTabsModule,
    RouterLink,
  ],
  templateUrl: './request-list.component.html',
})
export class RequestListComponent {
  private readonly service = inject(HrRequestService);
  private readonly employeeService = inject(EmployeeService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(PermissionService);

  protected readonly statuses = HR_REQUEST_STATUSES;
  protected readonly statusClass = (s: HrRequestStatus) => STATUS_CLASS[s];

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly onDuty = signal<OnDutyRequest[]>([]);
  protected readonly permissionRequests = signal<PermissionRequest[]>([]);
  protected readonly overtimeClaims = signal<OvertimeClaim[]>([]);
  protected readonly overtimeTypes = signal<OvertimeType[]>([]);
  protected readonly employees = signal<Employee[]>([]);

  /** Blank means every status; the queue opens on PENDING because that is the work. */
  protected readonly statusFilter = signal<HrRequestStatus | ''>('PENDING');

  protected readonly canCreateOd = computed(() => this.permissions.has(PERMISSIONS.OD_CREATE));
  protected readonly canApproveOd = computed(() => this.permissions.has(PERMISSIONS.OD_APPROVE));
  protected readonly canCreatePermission = computed(() => this.permissions.has(PERMISSIONS.PERMISSION_CREATE));
  protected readonly canApprovePermission = computed(() => this.permissions.has(PERMISSIONS.PERMISSION_APPROVE));
  protected readonly canCreateOvertime = computed(() => this.permissions.has(PERMISSIONS.OVERTIME_MANAGE));
  protected readonly canApproveOvertime = computed(() => this.permissions.has(PERMISSIONS.OVERTIME_APPROVE));
  protected readonly canManageTypes = computed(() => this.permissions.has(PERMISSIONS.HRMS_MASTER_MANAGE));

  protected readonly pendingCounts = computed(() => ({
    onDuty: this.onDuty().filter((r) => r.status === 'PENDING').length,
    permission: this.permissionRequests().filter((r) => r.status === 'PENDING').length,
    overtime: this.overtimeClaims().filter((r) => r.status === 'PENDING').length,
  }));

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    const status = this.statusFilter() || undefined;
    const query = status ? { status } : {};

    forkJoin({
      onDuty: this.service.onDuty(query),
      permissions: this.service.permissions(query),
      overtime: this.service.overtime(query),
      types: this.service.overtimeTypes(true),
      employees: this.employeeService.list({ pageSize: 100 }),
    }).subscribe({
      next: (res) => {
        if (res.onDuty.success) this.onDuty.set(res.onDuty.data.items);
        if (res.permissions.success) this.permissionRequests.set(res.permissions.data.items);
        if (res.overtime.success) this.overtimeClaims.set(res.overtime.data.items);
        if (res.types.success) this.overtimeTypes.set(res.types.data.items);
        if (res.employees.success) this.employees.set(res.employees.data.items);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected setStatus(value: HrRequestStatus | ''): void {
    this.statusFilter.set(value);
    this.load();
  }

  protected nameOf(r: { firstName: string; lastName: string | null }): string {
    return [r.firstName, r.lastName].filter(Boolean).join(' ');
  }

  protected minutesLabel(minutes: number | null): string {
    if (minutes === null) return '—';
    if (minutes < 60) return `${minutes}m`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
  }

  /** The rate as it was frozen onto an approved claim, in words. */
  protected rateLabel(claim: OvertimeClaim): string {
    if (!claim.rateBasis) return '—';
    return claim.rateBasis === 'FLAT_PER_HOUR'
      ? `flat ${claim.rateFlatPerHour}/hr`
      : `× ${claim.rateMultiplier}`;
  }

  /* ------------------------------ actions ------------------------------ */

  protected create(kind: RequestKind): void {
    const data: RequestDialogData = {
      kind,
      employees: this.employees(),
      overtimeTypes: this.overtimeTypes().filter((t) => t.isActive),
    };
    this.dialog
      .open(RequestDialogComponent, { data, width: '620px', maxWidth: '95vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: boolean) => {
        if (!saved) return;
        this.toast.success('Request submitted for approval.');
        this.load();
      });
  }

  protected decide(
    kind: RequestKind,
    request: OnDutyRequest | PermissionRequest | OvertimeClaim,
    decision: 'APPROVED' | 'REJECTED',
  ): void {
    const data: DecideDialogData = {
      kind,
      id: request.id,
      documentNumber: request.documentNumber,
      employeeName: `${request.employeeCode} — ${this.nameOf(request)}`,
      summary: this.summaryOf(kind, request),
      decision,
      ...(kind === 'OVERTIME'
        ? {
            claimedMinutes: (request as OvertimeClaim).claimedMinutes,
            recordedMinutes: (request as OvertimeClaim).recordedMinutes,
          }
        : {}),
    };
    this.dialog
      .open(DecideDialogComponent, { data, width: '560px', maxWidth: '95vw', autoFocus: false })
      .afterClosed()
      .subscribe((done?: boolean) => {
        if (!done) return;
        this.toast.success(`${request.documentNumber} ${decision === 'APPROVED' ? 'approved' : 'rejected'}.`);
        this.load();
      });
  }

  private summaryOf(kind: RequestKind, request: OnDutyRequest | PermissionRequest | OvertimeClaim): string {
    switch (kind) {
      case 'ON_DUTY': {
        const r = request as OnDutyRequest;
        return `${r.fromDate} to ${r.toDate} · ${r.workingDays} working day(s) · ${r.reason}`;
      }
      case 'PERMISSION': {
        const r = request as PermissionRequest;
        return `${r.permissionDate} ${r.fromTime}–${r.toTime} · ${r.minutes} minutes · ${r.reason}`;
      }
      case 'OVERTIME': {
        const r = request as OvertimeClaim;
        return `${r.overtimeDate} · ${r.claimedMinutes} minutes claimed · ${r.overtimeTypeName}`;
      }
      default:
        return '';
    }
  }

  protected cancel(kind: RequestKind, request: { id: string; documentNumber: string }): void {
    confirmDialog(this.dialog, {
      title: `Withdraw ${request.documentNumber}`,
      message: 'The request is withdrawn and stays on record as cancelled. Nothing about attendance changes.',
      confirmLabel: 'Withdraw',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      /*
       * Narrowed to the part all three responses share. The three observables
       * carry different payload types, and a union of them has no single
       * callable `subscribe` — but nothing here reads past `success`.
       */
      const request$: Observable<ApiResponse<{ documentNumber: string }>> =
        kind === 'ON_DUTY'
          ? this.service.cancelOnDuty(request.id)
          : kind === 'PERMISSION'
            ? this.service.cancelPermission(request.id)
            : this.service.cancelOvertime(request.id);

      request$.subscribe({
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

  protected openType(type: OvertimeType | null): void {
    const data: OvertimeTypeDialogData = { type };
    this.dialog
      .open(OvertimeTypeDialogComponent, { data, width: '620px', maxWidth: '95vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: boolean) => {
        if (!saved) return;
        this.toast.success(type ? 'Overtime type updated.' : 'Overtime type created.');
        this.load();
      });
  }
}
