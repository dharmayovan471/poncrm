import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, of, Subject, switchMap } from 'rxjs';
import type { CreateLeaveRequestInput, DayPortion } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import type { Employee } from '../models/employee.models';
import type { LeavePreview, LeaveType } from '../models/leave.models';
import { LeaveService } from '../services/leave.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface LeaveApplyDialogData {
  employees: Employee[];
  leaveTypes: LeaveType[];
}

const PORTION_LABEL: Record<DayPortion, string> = {
  FULL_DAY: 'Full day',
  FIRST_HALF: 'First half',
  SECOND_HALF: 'Second half',
};

/**
 * Applies for leave (spec §33).
 *
 * The dialog computes nothing. Every change is sent to the preview endpoint,
 * and what comes back is the day-by-day breakdown, the cost, and the list of
 * policy rules the request would break — worked out by the same code that will
 * enforce them on submit. The sandwich rule especially is the sort of thing
 * people argue about, so the form shows exactly which days were charged and
 * why rather than presenting a total to be taken on trust.
 */
@Component({
  selector: 'app-leave-apply-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './leave-apply-dialog.component.html',
})
export class LeaveApplyDialogComponent {
  protected readonly data = inject<LeaveApplyDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<LeaveApplyDialogComponent, boolean>);
  private readonly service = inject(LeaveService);

  protected readonly portions: DayPortion[] = ['FULL_DAY', 'FIRST_HALF', 'SECOND_HALF'];
  protected readonly portionLabel = (p: DayPortion) => PORTION_LABEL[p];

  protected readonly saving = signal(false);
  protected readonly previewing = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly previewError = signal<string | null>(null);
  protected readonly preview = signal<LeavePreview | null>(null);

  protected readonly employeeId = signal(this.data.employees[0]?.id ?? '');
  protected readonly leaveTypeId = signal(this.data.leaveTypes[0]?.id ?? '');
  /** Narrowed to this employee's leave policy once one loads — starts as every active type so the dropdown isn't empty while that request is in flight. */
  protected readonly availableLeaveTypes = signal<LeaveType[]>(this.data.leaveTypes);
  protected readonly fromDate = signal(today());
  protected readonly toDate = signal(today());
  protected readonly fromPortion = signal<DayPortion>('FULL_DAY');
  protected readonly toPortion = signal<DayPortion>('FULL_DAY');
  protected readonly reason = signal('');

  protected readonly selectedType = computed(() => this.availableLeaveTypes().find((t) => t.id === this.leaveTypeId()) ?? null);
  protected readonly isSingleDay = computed(() => this.fromDate() === this.toDate());

  /** Days inside the range that were charged despite not being working days. */
  protected readonly sandwichedDays = computed(() => this.preview()?.days.filter((d) => d.excludedReason?.includes('sandwiched')) ?? []);
  protected readonly freeDays = computed(
    () => this.preview()?.days.filter((d) => d.excludedReason && !d.excludedReason.includes('sandwiched')) ?? [],
  );

  /** "12 Sep, 13 Sep" — the dates themselves, since that is what gets queried. */
  protected readonly sandwichedDaysLabel = computed(() => this.dateList(this.sandwichedDays()));
  protected readonly freeDaysLabel = computed(() => this.dateList(this.freeDays()));

  private dateList(days: { leaveDate: string }[]): string {
    return days
      .map((d) => new Date(`${d.leaveDate}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }))
      .join(', ');
  }

  protected readonly canSubmit = computed(() => {
    const p = this.preview();
    return (
      !!this.employeeId() &&
      !!this.leaveTypeId() &&
      this.reason().trim().length > 0 &&
      !!p &&
      p.violations.length === 0 &&
      p.totalDays > 0 &&
      !this.previewing() &&
      !this.saving()
    );
  });

  private readonly trigger = new Subject<CreateLeaveRequestInput>();

  constructor() {
    this.trigger
      .pipe(
        debounceTime(300),
        switchMap((body) => {
          this.previewing.set(true);
          // Caught inside, so a single failure cannot complete the stream and
          // leave every later edit silently un-previewed.
          return this.service.preview(body).pipe(catchError((err: unknown) => of({ failed: extractApiError(err).message })));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        this.previewing.set(false);
        if (!('failed' in res) && res.success) {
          this.previewError.set(null);
          this.preview.set(res.data);
          return;
        }
        this.preview.set(null);
        this.previewError.set('failed' in res ? res.failed : res.error.message);
      });

    this.requestPreview();
    if (this.employeeId()) this.loadApplicableTypes(this.employeeId());
  }

  /** Refetches which leave types this employee's policy grants, and drops the current selection if it's no longer one of them. */
  protected onEmployeeChange(employeeId: string): void {
    this.employeeId.set(employeeId);
    this.loadApplicableTypes(employeeId);
    this.requestPreview();
  }

  private loadApplicableTypes(employeeId: string): void {
    this.service.applicableTypesFor(employeeId).subscribe({
      next: (res) => {
        if (!res.success) return;
        this.availableLeaveTypes.set(res.data.items);
        if (!res.data.items.some((t) => t.id === this.leaveTypeId())) {
          this.leaveTypeId.set(res.data.items[0]?.id ?? '');
          this.requestPreview();
        }
      },
      error: () => undefined,
    });
  }

  protected employeeName(e: Employee): string {
    return `${e.employeeCode} — ${[e.firstName, e.lastName].filter(Boolean).join(' ')}`;
  }

  protected set<T>(target: { set(v: T): void }, value: T): void {
    target.set(value);
    this.requestPreview();
  }

  protected onFromDate(value: string): void {
    this.fromDate.set(value);
    // Keeping the end date at or after the start saves the user a second edit
    // just to clear a validation error they did not ask for.
    if (value && this.toDate() < value) this.toDate.set(value);
    this.requestPreview();
  }

  private requestPreview(): void {
    const body = this.body();
    if (!body.employeeId || !body.leaveTypeId || !body.fromDate || !body.toDate) {
      this.preview.set(null);
      return;
    }
    this.trigger.next(body);
  }

  private body(): CreateLeaveRequestInput {
    return {
      employeeId: this.employeeId(),
      leaveTypeId: this.leaveTypeId(),
      fromDate: this.fromDate(),
      toDate: this.toDate(),
      fromPortion: this.fromPortion(),
      // A single-day request carries one portion, not two that could disagree.
      toPortion: this.isSingleDay() ? this.fromPortion() : this.toPortion(),
      reason: this.reason().trim() || 'Leave',
      documentId: null,
    };
  }

  protected save(): void {
    if (!this.canSubmit()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    this.service.apply({ ...this.body(), reason: this.reason().trim() }).subscribe({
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

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}

function today(): string {
  return new Date().toLocaleDateString('en-CA');
}
