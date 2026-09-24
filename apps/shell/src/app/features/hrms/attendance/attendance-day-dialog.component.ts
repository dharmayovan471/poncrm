import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ATTENDANCE_STATUSES, PERMISSIONS, type AttendanceStatus } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import type { SheetCell } from '../models/attendance.models';
import { AttendanceService } from '../services/attendance.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface AttendanceDayDialogData {
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  attendanceDate: string;
  /** Null when the roster has not generated this day yet. */
  cell: SheetCell | null;
}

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

/**
 * Marks a single day (spec §26–27).
 *
 * The dialog does not decide what the day is worth. It sends what was entered
 * and shows what came back, which is often not the same thing — an hour on the
 * clock entered as "present" comes back as absent, and the user should see that
 * happen rather than discover it at payroll.
 *
 * A locked day switches the dialog to raising a correction request instead,
 * because that is the only route a locked day has (§29).
 */
@Component({
  selector: 'app-attendance-day-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './attendance-day-dialog.component.html',
})
export class AttendanceDayDialogComponent {
  protected readonly data = inject<AttendanceDayDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<AttendanceDayDialogComponent, boolean>);
  private readonly service = inject(AttendanceService);
  private readonly permissions = inject(PermissionService);

  /* NOT_MARKED is not offered: it is a state the roster starts in, not a
     statement anyone makes about a day. */
  protected readonly statuses = ATTENDANCE_STATUSES.filter((s) => s !== 'NOT_MARKED');
  protected readonly statusLabel = (s: AttendanceStatus) => STATUS_LABEL[s];

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  /** What the server made of the entry, once it has answered. */
  protected readonly graded = signal<{ status: AttendanceStatus; payableDays: string; workedMinutes: number; lateMinutes: number; overtimeMinutes: number } | null>(null);

  protected readonly locked = this.data.cell?.isLocked ?? false;
  protected readonly canCorrect = computed(() => this.permissions.has(PERMISSIONS.ATTENDANCE_CORRECT));

  protected readonly status = signal<AttendanceStatus>(
    this.data.cell && this.data.cell.status !== 'NOT_MARKED' ? this.data.cell.status : 'PRESENT',
  );
  protected readonly checkIn = signal(this.toLocalTime(this.data.cell?.checkIn));
  protected readonly checkOut = signal(this.toLocalTime(this.data.cell?.checkOut));
  protected readonly remarks = signal('');
  protected readonly reason = signal('');

  /** Only a worked day has times to enter; leave and offs do not. */
  protected readonly needsTimes = computed(() => this.status() === 'PRESENT' || this.status() === 'HALF_DAY');

  protected readonly valid = computed(() => {
    if (this.locked) return this.reason().trim().length > 0;
    if (this.needsTimes() && !this.checkIn()) return false;
    if (this.checkIn() && this.checkOut() && this.checkOut() <= this.checkIn() && !this.overnight()) return false;
    return true;
  });

  /** A check-out earlier on the clock than the check-in belongs to the next day. */
  protected readonly overnight = signal(false);

  private toLocalTime(iso: string | null | undefined): string {
    if (!iso) return '';
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  /**
   * Builds a real instant from a wall-clock time on the day in question, in the
   * browser's own zone — the server stores instants, and a bare "22:00" cannot
   * say which day a night shift's punch-out belongs to.
   */
  private toInstant(clock: string, nextDay = false): string | null {
    if (!clock) return null;
    const base = new Date(`${this.data.attendanceDate}T${clock}:00`);
    if (nextDay) base.setDate(base.getDate() + 1);
    return base.toISOString();
  }

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    if (this.locked) {
      this.requestCorrection();
      return;
    }

    this.service
      .mark({
        employeeId: this.data.employeeId,
        attendanceDate: this.data.attendanceDate,
        status: this.status(),
        checkIn: this.needsTimes() ? this.toInstant(this.checkIn()) : null,
        checkOut: this.needsTimes() ? this.toInstant(this.checkOut(), this.overnight()) : null,
        source: 'MANUAL',
        remarks: this.remarks().trim() || null,
      })
      .subscribe({
        next: (res) => {
          this.saving.set(false);
          if (!res.success) {
            this.errorMessage.set(res.error.message);
            return;
          }
          const row = res.data;
          // Closed straight away when the server agreed; held open to explain
          // itself when it graded the day differently from what was asked.
          if (row.status === this.status()) {
            this.dialogRef.close(true);
            return;
          }
          this.graded.set({
            status: row.status,
            payableDays: row.payableDays,
            workedMinutes: row.workedMinutes,
            lateMinutes: row.lateMinutes,
            overtimeMinutes: row.overtimeMinutes,
          });
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.errorMessage.set(extractApiError(err).message);
        },
      });
  }

  private requestCorrection(): void {
    const attendanceId = this.data.cell?.id;
    if (!attendanceId) {
      this.saving.set(false);
      this.errorMessage.set('That day has no record to correct.');
      return;
    }
    this.service
      .requestCorrection({
        attendanceId,
        requestedStatus: this.status(),
        requestedCheckIn: this.needsTimes() ? this.toInstant(this.checkIn()) : null,
        requestedCheckOut: this.needsTimes() ? this.toInstant(this.checkOut(), this.overnight()) : null,
        reason: this.reason().trim(),
      })
      .subscribe({
        next: (res) => {
          this.saving.set(false);
          if (!res.success) {
            this.errorMessage.set(res.error.message);
            return;
          }
          this.dialogRef.close(true);
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.errorMessage.set(extractApiError(err).message);
        },
      });
  }

  protected acknowledge(): void {
    this.dialogRef.close(true);
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}
