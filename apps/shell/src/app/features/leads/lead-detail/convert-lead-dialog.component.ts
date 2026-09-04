import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { ConvertLeadInput } from '@pon/shared';
import type { Observable } from 'rxjs';

export interface ConvertLeadDialogData {
  leadName: string;
  expectedValue: number | null;
}

/** Small two-field dialog for the "Convert" action - captures `convertedValue`/`convertedNotes`. */
@Component({
  selector: 'app-convert-lead-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule],
  template: `
    <h2 mat-dialog-title>Convert "{{ data.leadName }}"</h2>
    <mat-dialog-content [formGroup]="form" class="flex flex-col gap-3">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Converted value</mat-label>
        <input matInput type="number" min="0" step="0.01" formControlName="convertedValue" cdkFocusInitial />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Notes</mat-label>
        <textarea matInput rows="3" formControlName="convertedNotes" maxlength="2000"></textarea>
      </mat-form-field>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" (click)="dialogRef.close(null)">Cancel</button>
      <button mat-flat-button color="primary" type="button" (click)="submit()">Convert</button>
    </mat-dialog-actions>
  `,
})
export class ConvertLeadDialogComponent {
  protected readonly dialogRef = inject(MatDialogRef<ConvertLeadDialogComponent>);
  protected readonly data = inject<ConvertLeadDialogData>(MAT_DIALOG_DATA);
  private readonly fb = inject(FormBuilder);

  protected readonly form = this.fb.group({
    convertedValue: [this.data.expectedValue],
    convertedNotes: [''],
  });

  protected submit(): void {
    const raw = this.form.getRawValue();
    const result: ConvertLeadInput = {
      convertedValue: raw.convertedValue ?? undefined,
      convertedNotes: raw.convertedNotes?.trim() ? raw.convertedNotes.trim() : undefined,
    };
    this.dialogRef.close(result);
  }
}

export function openConvertLeadDialog(
  dialog: MatDialog,
  data: ConvertLeadDialogData,
): Observable<ConvertLeadInput | null> {
  return dialog.open(ConvertLeadDialogComponent, { data, width: '440px' }).afterClosed();
}
