import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import type { Observable } from 'rxjs';

import type { CrmMasterRow } from '../models/crm-master.models';

export interface LostReasonDialogData {
  opportunityName: string;
  reasons: CrmMasterRow[];
}

export interface LostReasonResult {
  lostReasonId: string;
  comments?: string;
}

/**
 * Picks a lost reason from the tenant's master.
 *
 * A free-text prompt would mean guessing which master row the typed words
 * meant, and lost-reason analysis is only worth anything if the reasons group
 * reliably — so this offers the actual rows.
 */
@Component({
  selector: 'app-lost-reason-dialog',
  imports: [FormsModule, MatButtonModule, MatDialogModule],
  template: `
    <h2 mat-dialog-title>Close as lost</h2>
    <mat-dialog-content>
      <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
        {{ data.opportunityName }} will be closed and can no longer be moved between stages.
      </p>

      <label class="form-label" for="lostReason">Reason<span class="form-required">*</span></label>
      <select id="lostReason" class="form-select" [ngModel]="reasonId()" (ngModelChange)="reasonId.set($event)">
        <option value="">Select a reason</option>
        @for (reason of data.reasons; track reason.id) {
          <option [value]="reason.id">{{ reason.name }}</option>
        }
      </select>

      <label class="form-label mt-3" for="lostComments">Notes</label>
      <textarea
        id="lostComments"
        rows="2"
        class="form-input"
        placeholder="What happened?"
        [ngModel]="comments()"
        (ngModelChange)="comments.set($event)"
      ></textarea>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button type="button" class="btn-secondary" (click)="cancel()">Cancel</button>
      <button type="button" class="btn-primary" [disabled]="!reasonId()" (click)="confirm()">Mark lost</button>
    </mat-dialog-actions>
  `,
})
export class LostReasonDialogComponent {
  protected readonly data = inject<LostReasonDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<LostReasonDialogComponent, LostReasonResult | null>);

  protected readonly reasonId = signal('');
  protected readonly comments = signal('');

  protected cancel(): void {
    this.ref.close(null);
  }

  protected confirm(): void {
    const id = this.reasonId();
    if (!id) return;
    this.ref.close({ lostReasonId: id, comments: this.comments().trim() || undefined });
  }
}

export function lostReasonDialog(dialog: MatDialog, data: LostReasonDialogData): Observable<LostReasonResult | null> {
  return dialog.open(LostReasonDialogComponent, { data, width: '440px' }).afterClosed();
}
