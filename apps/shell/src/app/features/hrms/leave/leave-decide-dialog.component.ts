import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import type { LeaveRequest } from '../models/leave.models';
import { LeaveService } from '../services/leave.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface LeaveDecideDialogData {
  request: LeaveRequest;
  decision: 'APPROVED' | 'REJECTED';
}

/**
 * Approves or rejects a leave request (spec §33).
 *
 * A separate dialog from the on-duty/permission/overtime one because the
 * consequences differ enough to be worth stating: approving spends days off a
 * balance and marks the register, and rejecting hands the held days back. Both
 * are worth a sentence before the click.
 */
@Component({
  selector: 'app-leave-decide-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './leave-decide-dialog.component.html',
})
export class LeaveDecideDialogComponent {
  protected readonly data = inject<LeaveDecideDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<LeaveDecideDialogComponent, boolean>);
  private readonly service = inject(LeaveService);

  protected readonly approving = this.data.decision === 'APPROVED';
  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly remarks = signal('');

  protected readonly balanceAfter =
    this.data.request.balanceAtRequest === null
      ? null
      : Math.round((Number(this.data.request.balanceAtRequest) - Number(this.data.request.totalDays)) * 100) / 100;

  protected save(): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    this.service
      .decide(this.data.request.id, { decision: this.data.decision, decisionRemarks: this.remarks().trim() || null })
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
