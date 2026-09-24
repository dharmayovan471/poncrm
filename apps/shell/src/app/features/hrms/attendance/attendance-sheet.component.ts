import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { PERMISSIONS, type AttendanceStatus } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { AttendancePeriodLock, AttendanceSheet, SheetCell, SheetEmployee } from '../models/attendance.models';
import { AttendanceService } from '../services/attendance.service';
import { AttendanceDayDialogComponent, type AttendanceDayDialogData } from './attendance-day-dialog.component';

type LoadState = 'loading' | 'ready' | 'error';

/** The short letter shown in a grid cell, and how it reads. */
const STATUS_CODE: Record<AttendanceStatus, string> = {
  NOT_MARKED: '·',
  PRESENT: 'P',
  HALF_DAY: '½',
  ABSENT: 'A',
  WEEKLY_OFF: 'WO',
  HOLIDAY: 'H',
  ON_LEAVE: 'L',
  ON_OD: 'OD',
};

const STATUS_LABEL: Record<AttendanceStatus, string> = {
  NOT_MARKED: 'Not marked',
  PRESENT: 'Present',
  HALF_DAY: 'Half day',
  ABSENT: 'Absent',
  WEEKLY_OFF: 'Weekly off',
  HOLIDAY: 'Holiday',
  ON_LEAVE: 'On leave',
  ON_OD: 'On duty',
};

const STATUS_CLASS: Record<AttendanceStatus, string> = {
  NOT_MARKED: 'bg-white text-gray-300 dark:bg-gray-900 dark:text-gray-600',
  PRESENT: 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300',
  HALF_DAY: 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-200',
  ABSENT: 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300',
  WEEKLY_OFF: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400',
  HOLIDAY: 'bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-200',
  ON_LEAVE: 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-200',
  ON_OD: 'bg-teal-50 text-teal-700 dark:bg-teal-900/30 dark:text-teal-200',
};

/**
 * The attendance register (spec §26–29).
 *
 * The grid is the roster and the register at once: a generated month arrives
 * with weekly offs and holidays already filled in, and every other day sitting
 * at "not marked" until somebody says otherwise. That distinction is the whole
 * point — a blank day is not an absence, and payroll must be able to tell them
 * apart before it runs.
 */
@Component({
  selector: 'app-attendance-sheet',
  imports: [BreadcrumbComponent,
    DecimalPipe,
    FormsModule,
    MatIconModule,
    MatMenuModule,
    MatProgressSpinnerModule,
    RouterLink,],
  templateUrl: './attendance-sheet.component.html',
  styleUrl: './attendance-sheet.component.scss',
})
export class AttendanceSheetComponent {
  private readonly service = inject(AttendanceService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(PermissionService);

  protected readonly statusCode = STATUS_CODE;
  protected readonly statusLabel = STATUS_LABEL;
  protected readonly legend = Object.keys(STATUS_LABEL) as AttendanceStatus[];

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly sheet = signal<AttendanceSheet | null>(null);
  protected readonly locks = signal<AttendancePeriodLock[]>([]);
  protected readonly busy = signal(false);

  /** The month being viewed, as YYYY-MM. */
  protected readonly month = signal(new Date().toLocaleDateString('en-CA').slice(0, 7));

  protected readonly canMark = computed(() => this.permissions.has(PERMISSIONS.ATTENDANCE_MANAGE));
  protected readonly canRoster = computed(() => this.permissions.has(PERMISSIONS.ROSTER_MANAGE));
  protected readonly canLock = computed(() => this.permissions.has(PERMISSIONS.PAYROLL_LOCK));

  protected readonly fromDate = computed(() => `${this.month()}-01`);
  protected readonly toDate = computed(() => {
    const [y, m] = this.month().split('-').map(Number);
    // Day 0 of the next month is the last day of this one.
    return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
  });

  protected readonly monthLabel = computed(() =>
    new Date(`${this.fromDate()}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
  );

  /** The lock covering the month on screen, when there is one. */
  protected readonly activeLock = computed(() =>
    this.locks().find((l) => !l.unlockedAt && l.periodStart <= this.fromDate() && l.periodEnd >= this.toDate()) ?? null,
  );

  protected readonly employees = computed(() => this.sheet()?.employees ?? []);
  protected readonly dates = computed(() => this.sheet()?.dates ?? []);

  protected readonly totals = computed(() => {
    const rows = this.employees();
    return {
      headcount: rows.length,
      present: rows.reduce((s, r) => s + r.present, 0),
      halfDays: rows.reduce((s, r) => s + r.halfDays, 0),
      absent: rows.reduce((s, r) => s + r.absent, 0),
      onLeave: rows.reduce((s, r) => s + r.onLeave, 0),
      notMarked: rows.reduce((s, r) => s + r.notMarked, 0),
      payableDays: Math.round(rows.reduce((s, r) => s + r.payableDays, 0) * 100) / 100,
      overtimeHours: Math.round((rows.reduce((s, r) => s + r.overtimeMinutes, 0) / 60) * 10) / 10,
    };
  });

  /** True when the month has no rows at all — the roster has not been generated. */
  protected readonly notGenerated = computed(() => this.employees().every((e) => Object.keys(e.days).length === 0));

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.service.sheet({ fromDate: this.fromDate(), toDate: this.toDate() }).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.sheet.set(res.data);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });

    this.service.periodLocks().subscribe({
      next: (res) => { if (res.success) this.locks.set(res.data.items); },
      error: () => undefined,
    });
  }

  protected shiftMonth(delta: number): void {
    const [y, m] = this.month().split('-').map(Number);
    const d = new Date(Date.UTC(y!, m! - 1 + delta, 1));
    this.month.set(d.toISOString().slice(0, 7));
    this.load();
  }

  protected setMonth(value: string): void {
    if (!value) return;
    this.month.set(value);
    this.load();
  }

  /* ------------------------------ cells ------------------------------ */

  protected cell(employee: SheetEmployee, date: string): SheetCell | null {
    return employee.days[date] ?? null;
  }

  protected cellClass(cell: SheetCell | null): string {
    if (!cell) return 'bg-gray-50 text-gray-300 dark:bg-gray-800/40 dark:text-gray-600';
    return STATUS_CLASS[cell.status];
  }

  protected cellText(cell: SheetCell | null): string {
    // An absent cell and an ungenerated one look different on purpose: one says
    // "no", the other says "we never asked".
    return cell ? STATUS_CODE[cell.status] : '';
  }

  protected cellTitle(employee: SheetEmployee, date: string): string {
    const cell = this.cell(employee, date);
    if (!cell) return `${employee.name} — ${date}: no roster day generated`;
    const parts = [`${employee.name} — ${date}`, STATUS_LABEL[cell.status]];
    if (cell.checkIn) parts.push(`in ${this.time(cell.checkIn)}`);
    if (cell.checkOut) parts.push(`out ${this.time(cell.checkOut)}`);
    if (cell.lateMinutes > 0) parts.push(`${cell.lateMinutes} min late`);
    if (cell.overtimeMinutes > 0) parts.push(`${cell.overtimeMinutes} min OT`);
    if (cell.isLocked) parts.push('locked');
    return parts.join(' · ');
  }

  protected isWeekend(date: string): boolean {
    const day = new Date(`${date}T00:00:00Z`).getUTCDay();
    return day === 0 || day === 6;
  }

  protected dayNumber(date: string): string {
    return date.slice(8);
  }

  protected weekdayLetter(date: string): string {
    return ['S', 'M', 'T', 'W', 'T', 'F', 'S'][new Date(`${date}T00:00:00Z`).getUTCDay()] ?? '';
  }

  protected time(iso: string): string {
    return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }

  protected openDay(employee: SheetEmployee, date: string): void {
    if (!this.canMark()) return;
    const cell = this.cell(employee, date);
    const data: AttendanceDayDialogData = {
      employeeId: employee.employeeId,
      employeeName: employee.name,
      employeeCode: employee.employeeCode,
      attendanceDate: date,
      cell,
    };
    this.dialog
      .open(AttendanceDayDialogComponent, { data, width: '560px', maxWidth: '95vw', autoFocus: false })
      .afterClosed()
      .subscribe((changed?: boolean) => {
        if (changed) this.load();
      });
  }

  /* --------------------------- bulk actions --------------------------- */

  protected generateRoster(): void {
    confirmDialog(this.dialog, {
      title: `Generate ${this.monthLabel()}`,
      message:
        'Creates a day for every active employee, with weekly offs and holidays filled in. Days that already exist are left exactly as they are.',
      confirmLabel: 'Generate',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.generateRoster({ fromDate: this.fromDate(), toDate: this.toDate(), overwriteUnmarked: false }).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          const { created, skipped, employees } = res.data;
          this.toast.success(
            skipped > 0
              ? `${created} day(s) added for ${employees} employee(s); ${skipped} already existed and were left alone.`
              : `${created} day(s) created for ${employees} employee(s).`,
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

  protected lockMonth(): void {
    const unmarked = this.sheet()?.unmarkedDays ?? 0;
    confirmDialog(this.dialog, {
      title: `Lock ${this.monthLabel()}`,
      message:
        unmarked > 0
          ? `${unmarked} day(s) are still not marked. Locking freezes them as they stand — they will pay nothing. Changes afterwards need a correction request. Continue?`
          : 'Freezes the month so payroll can be run against it. Changes afterwards need a correction request.',
      confirmLabel: 'Lock',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.lockPeriod({ periodStart: this.fromDate(), periodEnd: this.toDate(), remarks: null }).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${this.monthLabel()} locked — ${res.data.daysLocked ?? 0} day(s).`);
          this.load();
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected unlockMonth(): void {
    const lock = this.activeLock();
    if (!lock) return;
    confirmDialog(this.dialog, {
      title: `Reopen ${this.monthLabel()}`,
      message:
        'Reopening a period that payroll may already have used is recorded and can be audited. Continue?',
      confirmLabel: 'Reopen',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.service.unlockPeriod(lock.id).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (!res.success) {
            this.toast.error(res.error.message);
            return;
          }
          this.toast.success(`${this.monthLabel()} reopened.`);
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
