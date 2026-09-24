import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import type { Observable } from 'rxjs';

export interface CustomerRequiredDialogData {
  leadName: string;
}

/**
 * Blocks "Convert to Opportunity" up front when a lead has no linked
 * customer yet, instead of letting the user discover the gap only when the
 * server rejects the conversion. Offers the one path forward - create the
 * customer now - rather than just refusing.
 */
@Component({
  selector: 'app-customer-required-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule],
  template: `
    <h2 mat-dialog-title class="flex items-center gap-2">
      <mat-icon class="text-amber-500">warning</mat-icon>
      Customer required
    </h2>
    <mat-dialog-content>
      <p class="text-sm text-gray-700 dark:text-gray-300">
        Customer is required before converting this Lead to an Opportunity.
      </p>
      <p class="mt-2 text-sm text-gray-500 dark:text-gray-400">
        Create a customer account from <strong>{{ data.leadName }}</strong> now, then convert to an opportunity.
      </p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" (click)="dialogRef.close(false)">Cancel</button>
      <button mat-flat-button color="primary" type="button" cdkFocusInitial (click)="dialogRef.close(true)">
        Create Customer
      </button>
    </mat-dialog-actions>
  `,
})
export class CustomerRequiredDialogComponent {
  protected readonly dialogRef = inject(MatDialogRef<CustomerRequiredDialogComponent>);
  protected readonly data = inject<CustomerRequiredDialogData>(MAT_DIALOG_DATA);
}

/** Opens `CustomerRequiredDialogComponent` and resolves `true` if the user chose to create the customer. */
export function customerRequiredDialog(dialog: MatDialog, data: CustomerRequiredDialogData): Observable<boolean | undefined> {
  return dialog.open(CustomerRequiredDialogComponent, { data, width: '440px' }).afterClosed();
}
