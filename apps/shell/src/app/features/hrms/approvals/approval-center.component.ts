import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTabsModule } from '@angular/material/tabs';
import { Router, RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { PERMISSIONS } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type { AttendanceCorrection } from '../models/attendance.models';
import type { LeaveRequest } from '../models/leave.models';
import type { OnDutyRequest, OvertimeClaim, PermissionRequest } from '../models/request.models';
import type { PayrollRun } from '../models/payroll.models';
import { AttendanceService } from '../services/attendance.service';
import { LeaveService } from '../services/leave.service';
import { HrRequestService } from '../services/hr-request.service';
import { PayrollService } from '../services/payroll.service';
import { DecideDialogComponent, type DecideDialogData } from '../requests/decide-dialog.component';
import { LeaveDecideDialogComponent, type LeaveDecideDialogData } from '../leave/leave-decide-dialog.component';

type LoadState = 'loading' | 'ready' | 'error';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * One inbox for everything awaiting the current user's decision — leave,
 * on-duty, permission, overtime and a calculated-but-unapproved payroll run.
 *
 * Deliberately thin: every list here is the same "pending" query each
 * module's own screen already runs, and every decision reuses that module's
 * own dialog (`DecideDialogComponent`, `LeaveDecideDialogComponent`) or, for
 * payroll, its own detail screen — where the validation issues that gate an
 * approval actually live. This page only aggregates; it owns no approval
 * logic of its own.
 */
@Component({
  selector: 'app-approval-center',
  imports: [BreadcrumbComponent, DatePipe, MatIconModule, MatProgressSpinnerModule, MatTabsModule, MoneyPipe, RouterLink],
  templateUrl: './approval-center.component.html',
})
export class ApprovalCenterComponent {
  private readonly leaveService = inject(LeaveService);
  private readonly requestService = inject(HrRequestService);
  private readonly payrollService = inject(PayrollService);
  private readonly attendanceService = inject(AttendanceService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);

  protected readonly permissionCodes = PERMISSIONS;
  protected readonly months = MONTHS;

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly leaveRequests = signal<LeaveRequest[]>([]);
  protected readonly onDuty = signal<OnDutyRequest[]>([]);
  protected readonly permissionRequests = signal<PermissionRequest[]>([]);
  protected readonly overtimeClaims = signal<OvertimeClaim[]>([]);
  protected readonly payrollRuns = signal<PayrollRun[]>([]);
  protected readonly attendanceCorrections = signal<AttendanceCorrection[]>([]);

  protected readonly canApproveLeave = computed(() => this.permissions.has(PERMISSIONS.LEAVE_APPROVE));
  protected readonly canApproveOd = computed(() => this.permissions.has(PERMISSIONS.OD_APPROVE));
  protected readonly canApprovePermission = computed(() => this.permissions.has(PERMISSIONS.PERMISSION_APPROVE));
  protected readonly canApproveOvertime = computed(() => this.permissions.has(PERMISSIONS.OVERTIME_APPROVE));
  protected readonly canApprovePayroll = computed(() => this.permissions.has(PERMISSIONS.PAYROLL_APPROVE));
  protected readonly canApproveAttendance = computed(() => this.permissions.has(PERMISSIONS.ATTENDANCE_APPROVE));

  protected readonly totalPending = computed(
    () =>
      this.leaveRequests().length +
      this.onDuty().length +
      this.permissionRequests().length +
      this.overtimeClaims().length +
      this.payrollRuns().length +
      this.attendanceCorrections().length,
  );

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    forkJoin({
      leave: this.canApproveLeave() ? this.leaveService.requests({ status: 'PENDING', pageSize: 100 }) : of(null),
      onDuty: this.canApproveOd() ? this.requestService.onDuty({ status: 'PENDING', pageSize: 100 }) : of(null),
      permission: this.canApprovePermission() ? this.requestService.permissions({ status: 'PENDING', pageSize: 100 }) : of(null),
      overtime: this.canApproveOvertime() ? this.requestService.overtime({ status: 'PENDING', pageSize: 100 }) : of(null),
      payroll: this.canApprovePayroll() ? this.payrollService.runs() : of(null),
      corrections: this.canApproveAttendance() ? this.attendanceService.corrections('PENDING') : of(null),
    }).subscribe({
      next: ({ leave, onDuty, permission, overtime, payroll, corrections }) => {
        if (leave) this.leaveRequests.set(leave.success ? leave.data.items : []);
        if (onDuty) this.onDuty.set(onDuty.success ? onDuty.data.items : []);
        if (permission) this.permissionRequests.set(permission.success ? permission.data.items : []);
        if (overtime) this.overtimeClaims.set(overtime.success ? overtime.data.items : []);
        if (payroll) {
          // Runs the calculation step has produced but nobody has approved yet.
          const pending = payroll.success ? payroll.data.items.filter((r) => r.status === 'CALCULATED' || r.status === 'PENDING_APPROVAL') : [];
          this.payrollRuns.set(pending);
        }
        if (corrections) this.attendanceCorrections.set(corrections.success ? corrections.data.items : []);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected nameOf(r: { firstName: string; lastName: string | null }): string {
    return [r.firstName, r.lastName].filter(Boolean).join(' ');
  }

  protected monthName(month: number): string {
    return MONTHS[month - 1] ?? String(month);
  }

  protected decideLeave(request: LeaveRequest, decision: 'APPROVED' | 'REJECTED'): void {
    const data: LeaveDecideDialogData = { request, decision };
    this.dialog
      .open(LeaveDecideDialogComponent, { data, width: '560px', maxWidth: '95vw', autoFocus: false })
      .afterClosed()
      .subscribe((done?: boolean) => {
        if (done) this.load();
      });
  }

  protected decideRequest(
    kind: 'ON_DUTY' | 'PERMISSION' | 'OVERTIME',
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
        ? { claimedMinutes: (request as OvertimeClaim).claimedMinutes, recordedMinutes: (request as OvertimeClaim).recordedMinutes }
        : {}),
    };
    this.dialog
      .open(DecideDialogComponent, { data, width: '560px', maxWidth: '95vw', autoFocus: false })
      .afterClosed()
      .subscribe((done?: boolean) => {
        if (done) this.load();
      });
  }

  private summaryOf(kind: 'ON_DUTY' | 'PERMISSION' | 'OVERTIME', request: OnDutyRequest | PermissionRequest | OvertimeClaim): string {
    if (kind === 'ON_DUTY') {
      const r = request as OnDutyRequest;
      return `${r.fromDate} to ${r.toDate} — ${r.purpose}`;
    }
    if (kind === 'PERMISSION') {
      const r = request as PermissionRequest;
      return `${r.permissionDate}, ${r.fromTime}–${r.toTime}`;
    }
    const r = request as OvertimeClaim;
    return `${r.overtimeDate} — ${r.overtimeTypeName}`;
  }

  protected decideCorrection(request: AttendanceCorrection, decision: 'APPROVED' | 'REJECTED'): void {
    const data: DecideDialogData = {
      kind: 'ATTENDANCE_CORRECTION',
      id: request.id,
      documentNumber: request.attendanceDate,
      employeeName: `${request.employeeCode} — ${this.nameOf(request)}`,
      summary: `${request.attendanceDate}: ${request.previousStatus} → ${request.requestedStatus} — ${request.reason}`,
      decision,
    };
    this.dialog
      .open(DecideDialogComponent, { data, width: '560px', maxWidth: '95vw', autoFocus: false })
      .afterClosed()
      .subscribe((done?: boolean) => {
        if (done) this.load();
      });
  }

  /** Payroll approval needs the run's own validation-issue view, not a blind approve from a summary row. */
  protected reviewPayrollRun(run: PayrollRun): void {
    void this.router.navigate(['/hrms/payroll', run.id]);
  }
}
