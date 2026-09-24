import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import type { Observable } from 'rxjs';

import type { CrmMasterRow } from '../models/crm-master.models';

export interface ReopenOpportunityDialogData {
  opportunityName: string;
  opportunityNumber: string;
  expectedValue: string;
  /** Open stages only — re-opening into another closed stage is refused server-side. */
  stages: CrmMasterRow[];
}

export interface ReopenOpportunityResult {
  stageId?: string;
  reason: string;
  expectedValue?: number;
  expectedClosingDate?: string;
}

/**
 * Re-opens a closed enquiry for the same customer — the repeat-order case.
 * The reason is mandatory because this is the one action that puts a deal
 * that has already been reported as won or lost back into the pipeline.
 */
@Component({
  selector: 'app-reopen-opportunity-dialog',
  imports: [FormsModule, MatButtonModule, MatDialogModule],
  template: `
    <h2 mat-dialog-title>Re-open enquiry</h2>
    <mat-dialog-content>
      <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
        {{ data.opportunityNumber }} goes back into the pipeline for the same customer. Its requirements, follow-ups,
        history and every sale order already raised against it stay exactly as they are — new orders are added alongside them.
      </p>

      <label class="form-label" for="reopenStage">Re-open into stage</label>
      <select id="reopenStage" class="form-select" [ngModel]="stageId()" (ngModelChange)="stageId.set($event)">
        <option value="">Default (first) stage</option>
        @for (stage of data.stages; track stage.id) {
          <option [value]="stage.id">{{ stage.name }}</option>
        }
      </select>

      <label class="form-label mt-3" for="reopenReason">Reason<span class="form-required">*</span></label>
      <textarea
        id="reopenReason"
        rows="2"
        class="form-input"
        placeholder="e.g. Customer has ordered a further 20 units on the same specification"
        [ngModel]="reason()"
        (ngModelChange)="reason.set($event)"
      ></textarea>

      <div class="mt-3 grid grid-cols-2 gap-3">
        <div>
          <label class="form-label" for="reopenValue">Revised expected value</label>
          <input
            id="reopenValue"
            type="number"
            min="0"
            step="0.01"
            class="form-input"
            [placeholder]="data.expectedValue"
            [ngModel]="expectedValue()"
            (ngModelChange)="expectedValue.set($event)"
          />
          <p class="form-helper">Blank keeps the current figure.</p>
        </div>
        <div>
          <label class="form-label" for="reopenClose">Expected close</label>
          <input
            id="reopenClose"
            type="date"
            class="form-input"
            [ngModel]="expectedClosingDate()"
            (ngModelChange)="expectedClosingDate.set($event)"
          />
        </div>
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button type="button" class="btn-secondary" (click)="cancel()">Cancel</button>
      <button type="button" class="btn-primary" [disabled]="!reason().trim()" (click)="confirm()">Re-open</button>
    </mat-dialog-actions>
  `,
})
export class ReopenOpportunityDialogComponent {
  protected readonly data = inject<ReopenOpportunityDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<ReopenOpportunityDialogComponent, ReopenOpportunityResult | null>);

  protected readonly stageId = signal('');
  protected readonly reason = signal('');
  protected readonly expectedValue = signal<number | null>(null);
  protected readonly expectedClosingDate = signal('');

  protected cancel(): void {
    this.ref.close(null);
  }

  protected confirm(): void {
    const reason = this.reason().trim();
    if (!reason) return;
    const value = this.expectedValue();
    this.ref.close({
      stageId: this.stageId() || undefined,
      reason,
      expectedValue: value === null || (value as unknown as string) === '' ? undefined : Number(value),
      expectedClosingDate: this.expectedClosingDate() || undefined,
    });
  }
}

export function reopenOpportunityDialog(dialog: MatDialog, data: ReopenOpportunityDialogData): Observable<ReopenOpportunityResult | null> {
  return dialog.open(ReopenOpportunityDialogComponent, { data, width: '520px' }).afterClosed();
}
