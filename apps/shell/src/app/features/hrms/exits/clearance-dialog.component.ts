import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import type { ClearanceItem } from '../models/exit.models';
import { HrExitService } from '../services/exit.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface ClearanceDialogData {
  exitId: string;
  item: ClearanceItem;
  status: 'CLEARED' | 'BLOCKED';
}

/**
 * A department signing off, or refusing to (spec §43).
 *
 * Blocking is the point of the list: while any item is blocked the settlement
 * can still be worked out, but it cannot be approved. A block without a reason
 * leaves the employee with nothing to act on, so one is required.
 */
@Component({
  selector: 'app-clearance-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './clearance-dialog.component.html',
})
export class ClearanceDialogComponent {
  protected readonly data = inject<ClearanceDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<ClearanceDialogComponent, boolean>);
  private readonly service = inject(HrExitService);

  protected readonly blocking = this.data.status === 'BLOCKED';

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly remarks = signal(this.data.item.remarks ?? '');
  protected readonly recoveryAmount = signal(Number(this.data.item.recoveryAmount ?? 0));

  protected readonly valid = computed(() => {
    if (this.blocking && !this.remarks().trim()) return false;
    return Number(this.recoveryAmount()) >= 0;
  });

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    this.service
      .decideClearance(this.data.exitId, this.data.item.id, {
        status: this.data.status,
        remarks: this.remarks().trim() || null,
        recoveryAmount: Number(this.recoveryAmount()) || 0,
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
