import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { DAY_PORTIONS, ON_DUTY_PURPOSES, type DayPortion, type OnDutyPurpose } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import type { Employee } from '../models/employee.models';
import type { OvertimeType, PermissionUsage } from '../models/request.models';
import { HrRequestService } from '../services/hr-request.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export type RequestKind = 'ON_DUTY' | 'PERMISSION' | 'OVERTIME';

export interface RequestDialogData {
  kind: RequestKind;
  employees: Employee[];
  overtimeTypes: OvertimeType[];
}

const PURPOSE_LABEL: Record<OnDutyPurpose, string> = {
  CLIENT_VISIT: 'Client visit',
  SITE_WORK: 'Site work',
  TRAINING: 'Training',
  OFFICIAL_TRAVEL: 'Official travel',
  OTHER: 'Other',
};

const PORTION_LABEL: Record<DayPortion, string> = {
  FULL_DAY: 'Full day',
  FIRST_HALF: 'First half',
  SECOND_HALF: 'Second half',
};

const TITLE: Record<RequestKind, string> = {
  ON_DUTY: 'On-duty request',
  PERMISSION: 'Permission request',
  OVERTIME: 'Overtime claim',
};

/**
 * Raises one of the three attendance requests (spec §28).
 *
 * One dialog rather than three because the shape is the same in each case —
 * pick an employee, say when and why — and the differences are a handful of
 * fields. Splitting it would have meant three copies of the same employee
 * picker and the same submit handling.
 *
 * Nothing here decides anything: the request is created PENDING, and the
 * register is untouched until somebody approves it.
 */
@Component({
  selector: 'app-request-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './request-dialog.component.html',
})
export class RequestDialogComponent {
  protected readonly data = inject<RequestDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<RequestDialogComponent, boolean>);
  private readonly service = inject(HrRequestService);

  protected readonly title = TITLE[this.data.kind];
  protected readonly purposes = ON_DUTY_PURPOSES;
  protected readonly portions = DAY_PORTIONS;
  protected readonly purposeLabel = (p: OnDutyPurpose) => PURPOSE_LABEL[p];
  protected readonly portionLabel = (p: DayPortion) => PORTION_LABEL[p];

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly usage = signal<PermissionUsage | null>(null);

  protected readonly employeeId = signal(this.data.employees[0]?.id ?? '');
  protected readonly reason = signal('');

  /* on duty */
  protected readonly fromDate = signal(today());
  protected readonly toDate = signal(today());
  protected readonly dayPortion = signal<DayPortion>('FULL_DAY');
  protected readonly purpose = signal<OnDutyPurpose>('CLIENT_VISIT');
  protected readonly location = signal('');

  /* permission */
  protected readonly permissionDate = signal(today());
  protected readonly fromTime = signal('14:00');
  protected readonly toTime = signal('15:00');

  /* overtime */
  protected readonly overtimeDate = signal(today());
  protected readonly overtimeTypeId = signal(
    this.data.overtimeTypes.find((t) => t.isDefault)?.id ?? this.data.overtimeTypes[0]?.id ?? '',
  );
  protected readonly claimedMinutes = signal(60);

  /** A half day only means something on a single date, so the control hides on a range. */
  protected readonly isSingleDay = computed(() => this.fromDate() === this.toDate());

  protected readonly permissionMinutes = computed(() => {
    const minutes = toMinutes(this.toTime()) - toMinutes(this.fromTime());
    return minutes > 0 ? minutes : 0;
  });

  /** Warned about in the form rather than only on submit. */
  protected readonly permissionWarning = computed(() => {
    const u = this.usage();
    if (!u) return null;
    const minutes = this.permissionMinutes();
    if (u.maxMinutesPerRequest > 0 && minutes > u.maxMinutesPerRequest) {
      return `A single permission may not exceed ${u.maxMinutesPerRequest} minutes.`;
    }
    if (u.maxPerMonth > 0 && u.used >= u.maxPerMonth) {
      return `${u.used} of ${u.maxPerMonth} permissions have already been used this month.`;
    }
    if (u.maxMinutesPerMonth > 0 && u.minutesUsed + minutes > u.maxMinutesPerMonth) {
      return `That would take the month to ${u.minutesUsed + minutes} of ${u.maxMinutesPerMonth} minutes.`;
    }
    return null;
  });

  protected readonly valid = computed(() => {
    if (!this.employeeId()) return false;
    switch (this.data.kind) {
      case 'ON_DUTY':
        return !!this.fromDate() && !!this.toDate() && this.toDate() >= this.fromDate() && this.reason().trim().length > 0;
      case 'PERMISSION':
        return !!this.permissionDate() && this.permissionMinutes() > 0 && this.reason().trim().length > 0;
      case 'OVERTIME':
        return !!this.overtimeDate() && !!this.overtimeTypeId() && this.claimedMinutes() > 0;
      default:
        return false;
    }
  });

  constructor() {
    if (this.data.kind === 'PERMISSION') this.loadUsage();
  }

  protected employeeName(e: Employee): string {
    return `${e.employeeCode} — ${[e.firstName, e.lastName].filter(Boolean).join(' ')}`;
  }

  protected onEmployeeChange(id: string): void {
    this.employeeId.set(id);
    if (this.data.kind === 'PERMISSION') this.loadUsage();
  }

  protected onPermissionDateChange(date: string): void {
    this.permissionDate.set(date);
    // The allowance is per calendar month, so moving the date can change it.
    if (date) this.loadUsage();
  }

  private loadUsage(): void {
    const employeeId = this.employeeId();
    const date = this.permissionDate();
    if (!employeeId || !date) return;
    this.service.permissionUsage(employeeId, date).subscribe({
      next: (res) => { if (res.success) this.usage.set(res.data); },
      error: () => this.usage.set(null),
    });
  }

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    const done = {
      next: (res: { success: boolean; error?: { message: string } }) => {
        this.saving.set(false);
        if (!res.success) {
          this.errorMessage.set(res.error?.message ?? 'Could not save the request.');
          return;
        }
        this.dialogRef.close(true);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.errorMessage.set(extractApiError(err).message);
      },
    };

    switch (this.data.kind) {
      case 'ON_DUTY':
        this.service
          .createOnDuty({
            employeeId: this.employeeId(),
            fromDate: this.fromDate(),
            toDate: this.toDate(),
            // A range is always full days; the server rejects anything else.
            dayPortion: this.isSingleDay() ? this.dayPortion() : 'FULL_DAY',
            purpose: this.purpose(),
            location: this.location().trim() || null,
            reason: this.reason().trim(),
          })
          .subscribe(done);
        break;
      case 'PERMISSION':
        this.service
          .createPermission({
            employeeId: this.employeeId(),
            permissionDate: this.permissionDate(),
            fromTime: this.fromTime(),
            toTime: this.toTime(),
            reason: this.reason().trim(),
          })
          .subscribe(done);
        break;
      case 'OVERTIME':
        this.service
          .createOvertime({
            employeeId: this.employeeId(),
            overtimeDate: this.overtimeDate(),
            overtimeTypeId: this.overtimeTypeId(),
            claimedMinutes: Number(this.claimedMinutes()),
            reason: this.reason().trim() || null,
          })
          .subscribe(done);
        break;
      default:
        this.saving.set(false);
    }
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}

function today(): string {
  return new Date().toLocaleDateString('en-CA');
}

function toMinutes(clock: string): number {
  const [h, m] = clock.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}
