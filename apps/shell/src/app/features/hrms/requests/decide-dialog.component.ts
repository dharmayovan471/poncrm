import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import { AttendanceService } from '../services/attendance.service';
import { HrRequestService } from '../services/hr-request.service';
import type { RequestKind } from './request-dialog.component';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface DecideDialogData {
  /** ATTENDANCE_CORRECTION is decided through the same dialog since it's the same "approve/reject a change to attendance" shape, but it isn't one of the three request types this dialog was originally built for, so it's kept out of the shared `RequestKind` union. */
  kind: RequestKind | 'ATTENDANCE_CORRECTION';
  id: string;
  documentNumber: string;
  employeeName: string;
  /** A one-line summary of what is being decided, built by the caller. */
  summary: string;
  decision: 'APPROVED' | 'REJECTED';
  /** Overtime only: what was claimed, and what the register actually measured. */
  claimedMinutes?: number;
  recordedMinutes?: number;
}

/**
 * Approves or rejects a request (spec §28).
 *
 * Kept as a deliberate dialog rather than a one-click action because approving
 * writes through to the attendance register, and for overtime it also settles
 * how many minutes get paid. A decision that changes payable days should take a
 * moment and leave a remark behind.
 */
@Component({
  selector: 'app-decide-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './decide-dialog.component.html',
})
export class DecideDialogComponent {
  protected readonly data = inject<DecideDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<DecideDialogComponent, boolean>);
  private readonly service = inject(HrRequestService);
  private readonly attendanceService = inject(AttendanceService);

  protected readonly approving = this.data.decision === 'APPROVED';

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly remarks = signal('');
  protected readonly approvedMinutes = signal(this.data.claimedMinutes ?? 0);

  protected readonly isOvertime = this.data.kind === 'OVERTIME';

  /** The register and the claim disagreeing is the thing an approver needs to see. */
  protected readonly discrepancy = computed(() => {
    if (!this.isOvertime || this.data.recordedMinutes === undefined || this.data.claimedMinutes === undefined) return null;
    const difference = this.data.claimedMinutes - this.data.recordedMinutes;
    if (difference === 0) return null;
    return difference > 0
      ? `The claim is ${difference} minutes more than the register recorded (${this.data.recordedMinutes}).`
      : `The claim is ${-difference} minutes less than the register recorded (${this.data.recordedMinutes}).`;
  });

  protected readonly valid = computed(() => {
    if (!this.approving || !this.isOvertime) return true;
    const minutes = Number(this.approvedMinutes());
    return minutes >= 0 && minutes <= (this.data.claimedMinutes ?? 0);
  });

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    const done = {
      next: (res: { success: boolean; error?: { message: string } }) => {
        this.saving.set(false);
        if (!res.success) {
          this.errorMessage.set(res.error?.message ?? 'Could not record the decision.');
          return;
        }
        this.dialogRef.close(true);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.errorMessage.set(extractApiError(err).message);
      },
    };

    const body = { decision: this.data.decision, decisionRemarks: this.remarks().trim() || null };

    switch (this.data.kind) {
      case 'ON_DUTY':
        this.service.decideOnDuty(this.data.id, body).subscribe(done);
        break;
      case 'PERMISSION':
        this.service.decidePermission(this.data.id, body).subscribe(done);
        break;
      case 'OVERTIME':
        this.service
          .decideOvertime(this.data.id, {
            ...body,
            // Only sent on an approval; a rejection pays nothing by definition.
            ...(this.approving ? { approvedMinutes: Number(this.approvedMinutes()) } : {}),
          })
          .subscribe(done);
        break;
      case 'ATTENDANCE_CORRECTION':
        this.attendanceService.decideCorrection(this.data.id, body).subscribe(done);
        break;
      default:
        this.saving.set(false);
    }
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}
