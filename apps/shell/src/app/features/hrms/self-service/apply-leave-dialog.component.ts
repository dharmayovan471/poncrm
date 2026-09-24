import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { catchError, debounceTime, of, switchMap } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import type { LeavePreview } from '../models/leave.models';
import type { SelfLeaveBalance, SelfLeaveType } from '../models/self-service.models';
import { SelfServiceService } from '../services/self-service.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface ApplyLeaveDialogData {
  leaveTypes: SelfLeaveType[];
  balances: SelfLeaveBalance[];
}

/**
 * Applying for one's own leave (spec §45).
 *
 * The cost is priced live as the dates change, because the sandwich rule means
 * a Friday-to-Monday request can charge four days rather than two — and finding
 * that out after submitting is how people end up withdrawing requests.
 */
@Component({
  selector: 'app-apply-leave-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './apply-leave-dialog.component.html',
})
export class ApplyLeaveDialogComponent {
  protected readonly data = inject<ApplyLeaveDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<ApplyLeaveDialogComponent, boolean>);
  private readonly service = inject(SelfServiceService);

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly leaveTypeId = signal(this.data.leaveTypes[0]?.id ?? '');
  protected readonly fromDate = signal(new Date().toLocaleDateString('en-CA'));
  protected readonly toDate = signal(new Date().toLocaleDateString('en-CA'));
  protected readonly fromPortion = signal<'FULL_DAY' | 'FIRST_HALF' | 'SECOND_HALF'>('FULL_DAY');
  protected readonly toPortion = signal<'FULL_DAY' | 'FIRST_HALF' | 'SECOND_HALF'>('FULL_DAY');
  protected readonly reason = signal('');

  protected readonly preview = signal<LeavePreview | null>(null);
  protected readonly previewing = signal(false);

  protected readonly selectedType = computed(() => this.data.leaveTypes.find((t) => t.id === this.leaveTypeId()) ?? null);
  protected readonly balance = computed(() => this.data.balances.find((b) => b.leaveTypeId === this.leaveTypeId()) ?? null);
  protected readonly singleDay = computed(() => this.fromDate() === this.toDate());
  protected readonly datesValid = computed(() => this.toDate() >= this.fromDate());

  protected readonly valid = computed(
    () => !!this.leaveTypeId() && this.datesValid() && this.reason().trim().length > 0,
  );

  /** Re-priced on every change to the request, so the figure on screen is never stale. */
  private readonly request = computed(() => ({
    leaveTypeId: this.leaveTypeId(),
    fromDate: this.fromDate(),
    toDate: this.toDate(),
    fromPortion: this.fromPortion(),
    // A single-day request has one portion, not two that could disagree.
    toPortion: this.singleDay() ? this.fromPortion() : this.toPortion(),
    reason: this.reason().trim() || 'preview',
  }));

  constructor() {
    toObservable(this.request)
      .pipe(
        debounceTime(350),
        switchMap((body) => {
          if (!body.leaveTypeId || body.toDate < body.fromDate) return of(null);
          this.previewing.set(true);
          // The catch lives inside the switchMap on purpose: an error thrown
          // outward would end the stream and the preview would stop updating
          // for the rest of the dialog's life.
          return this.service.previewLeave(body).pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        this.previewing.set(false);
        this.preview.set(res && res.success ? res.data : null);
      });
  }

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    this.service
      .applyLeave({
        leaveTypeId: this.leaveTypeId(),
        fromDate: this.fromDate(),
        toDate: this.toDate(),
        fromPortion: this.fromPortion(),
        toPortion: this.singleDay() ? this.fromPortion() : this.toPortion(),
        reason: this.reason().trim(),
        documentId: null,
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

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}
