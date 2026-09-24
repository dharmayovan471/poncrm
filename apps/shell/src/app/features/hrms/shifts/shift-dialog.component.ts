import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { ShiftInput } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import type { Shift } from '../models/attendance.models';
import { ShiftService } from '../services/attendance.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface ShiftDialogData {
  /** Null when creating. */
  shift: Shift | null;
}

const WEEKDAYS = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
];

const OCCURRENCES = [1, 2, 3, 4, 5];

/**
 * Defines a shift: its timings, how much lateness is forgiven, what counts as a
 * day, and which days of the week are off (spec §25).
 *
 * Editing a shift changes how days are graded from now on. Attendance already
 * marked keeps its own copy of the timings it was judged against, which the
 * dialog says plainly rather than leaving the user to wonder.
 */
@Component({
  selector: 'app-shift-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './shift-dialog.component.html',
})
export class ShiftDialogComponent {
  protected readonly data = inject<ShiftDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<ShiftDialogComponent, Shift>);
  private readonly service = inject(ShiftService);

  protected readonly weekdays = WEEKDAYS;
  protected readonly occurrences = OCCURRENCES;

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  private readonly existing = this.data.shift;

  protected code = signal(this.existing?.code ?? '');
  protected name = signal(this.existing?.name ?? '');
  protected description = signal(this.existing?.description ?? '');
  protected startTime = signal(this.existing?.startTime ?? '09:00');
  protected endTime = signal(this.existing?.endTime ?? '18:00');
  protected breakMinutes = signal(this.existing?.breakMinutes ?? 60);
  protected graceLateMinutes = signal(this.existing?.graceLateMinutes ?? 10);
  protected graceEarlyMinutes = signal(this.existing?.graceEarlyMinutes ?? 10);
  protected fullDayMinutes = signal(this.existing?.fullDayMinutes ?? 480);
  protected halfDayMinutes = signal(this.existing?.halfDayMinutes ?? 240);
  protected weeklyOffDays = signal<number[]>(this.existing?.weeklyOffDays ?? [0]);
  protected alternateOffDay = signal<number | null>(this.existing?.alternateOffDay ?? null);
  protected alternateOffWeeks = signal<number[]>(this.existing?.alternateOffWeeks ?? []);
  protected overtimeAfterMinutes = signal(this.existing?.overtimeAfterMinutes ?? 30);
  protected isDefault = signal(this.existing?.isDefault ?? false);
  protected isActive = signal(this.existing?.isActive ?? true);

  /** A shift ending at or before it starts runs through midnight. */
  protected readonly crossesMidnight = computed(() => toMinutes(this.endTime()) <= toMinutes(this.startTime()));

  /** Paid time inside the shift, so the thresholds below have something to sit against. */
  protected readonly scheduledMinutes = computed(() => {
    const start = toMinutes(this.startTime());
    let end = toMinutes(this.endTime());
    if (end <= start) end += 24 * 60;
    return Math.max(0, end - start - this.breakMinutes());
  });

  protected readonly thresholdWarning = computed(() =>
    this.fullDayMinutes() > this.scheduledMinutes()
      ? 'A full day needs more minutes than the shift actually schedules, so nobody can ever earn one.'
      : null,
  );

  protected readonly valid = computed(
    () =>
      this.code().trim().length > 0 &&
      this.name().trim().length > 0 &&
      this.startTime() !== this.endTime() &&
      this.halfDayMinutes() < this.fullDayMinutes() &&
      (this.alternateOffWeeks().length === 0 || this.alternateOffDay() !== null),
  );

  protected toggleWeeklyOff(day: number): void {
    this.weeklyOffDays.update((days) => (days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort()));
  }

  protected toggleOccurrence(week: number): void {
    this.alternateOffWeeks.update((weeks) =>
      weeks.includes(week) ? weeks.filter((w) => w !== week) : [...weeks, week].sort(),
    );
  }

  protected setAlternateOffDay(value: string): void {
    const day = value === '' ? null : Number(value);
    this.alternateOffDay.set(day);
    // Clearing the day makes the week selection meaningless, so it goes too.
    if (day === null) this.alternateOffWeeks.set([]);
  }

  protected hours(minutes: number): string {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
  }

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    const body: ShiftInput = {
      code: this.code().trim(),
      name: this.name().trim(),
      description: this.description().trim() || null,
      startTime: this.startTime(),
      endTime: this.endTime(),
      breakMinutes: Number(this.breakMinutes()),
      graceLateMinutes: Number(this.graceLateMinutes()),
      graceEarlyMinutes: Number(this.graceEarlyMinutes()),
      fullDayMinutes: Number(this.fullDayMinutes()),
      halfDayMinutes: Number(this.halfDayMinutes()),
      weeklyOffDays: this.weeklyOffDays(),
      alternateOffDay: this.alternateOffDay(),
      alternateOffWeeks: this.alternateOffWeeks(),
      overtimeAfterMinutes: Number(this.overtimeAfterMinutes()),
      isDefault: this.isDefault(),
      isActive: this.isActive(),
    };

    const request = this.existing ? this.service.update(this.existing.id, body) : this.service.create(body);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          return;
        }
        this.dialogRef.close(res.data);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.errorMessage.set(extractApiError(err).message);
      },
    });
  }

  protected cancel(): void {
    this.dialogRef.close();
  }
}

function toMinutes(clock: string): number {
  const [h, m] = clock.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}
