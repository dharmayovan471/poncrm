import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import type { Observable } from 'rxjs';

export interface PromptDialogData {
  title: string;
  label: string;
  message?: string;
  confirmLabel?: string;
  required?: boolean;
  maxLength?: number;
}

/** Generic single-textarea prompt dialog - used wherever an action needs one free-text reason (mark lost, cancel follow-up). */
@Component({
  selector: 'app-prompt-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content>
      @if (data.message) {
        <p class="mb-3 text-sm text-gray-700 dark:text-gray-300">{{ data.message }}</p>
      }
      <div>
        <label class="form-label" for="promptDialogField">
          {{ data.label }}
          @if (data.required !== false) {
            <span class="form-required">*</span>
          }
        </label>
        <textarea
          id="promptDialogField"
          class="form-textarea"
          [class.has-error]="control.invalid && control.touched"
          rows="3"
          [formControl]="control"
          [maxlength]="data.maxLength ?? 500"
          cdkFocusInitial
        ></textarea>
        @if (control.invalid && control.touched) {
          <p class="form-error-text">This field is required.</p>
        }
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" (click)="dialogRef.close(null)">Cancel</button>
      <button mat-flat-button color="primary" type="button" (click)="submit()">
        {{ data.confirmLabel ?? 'Submit' }}
      </button>
    </mat-dialog-actions>
  `,
})
export class PromptDialogComponent {
  protected readonly dialogRef = inject(MatDialogRef<PromptDialogComponent>);
  protected readonly data = inject<PromptDialogData>(MAT_DIALOG_DATA);
  private readonly fb = inject(FormBuilder);

  protected readonly control = this.fb.nonNullable.control('', this.data.required === false ? [] : [Validators.required]);

  protected submit(): void {
    if (this.control.invalid) {
      this.control.markAsTouched();
      return;
    }
    this.dialogRef.close(this.control.value.trim());
  }
}

/** Opens `PromptDialogComponent` and resolves the entered text, or `null` if cancelled. */
export function promptDialog(dialog: MatDialog, data: PromptDialogData): Observable<string | null> {
  return dialog.open(PromptDialogComponent, { data, width: '440px' }).afterClosed();
}
