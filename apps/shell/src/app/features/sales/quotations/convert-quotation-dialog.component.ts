import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import type { ConvertSalesQuotationInput } from '@pon/shared';
import type { Observable } from 'rxjs';

import type { Warehouse } from '../../purchase/models/purchase.models';

export interface ConvertQuotationDialogData {
  quotationNumber: string;
  warehouses: Warehouse[];
}

/**
 * A quotation carries no fulfillment warehouse or backorder policy of its own
 * — those only exist once it becomes an order — so conversion is this one
 * small dialog rather than a routed form, matching what
 * `convertSalesQuotationSchema` actually asks for.
 */
@Component({
  selector: 'app-convert-quotation-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatCheckboxModule],
  template: `
    <h2 mat-dialog-title>Convert {{ data.quotationNumber }} to a Sale Order</h2>
    <mat-dialog-content [formGroup]="form" class="flex flex-col gap-3">
      <div>
        <label class="form-label" for="orderDate">Order date<span class="form-required">*</span></label>
        <input id="orderDate" class="form-input" type="date" formControlName="orderDate" cdkFocusInitial />
      </div>
      <div>
        <label class="form-label" for="expectedDeliveryDate">Expected delivery date</label>
        <input id="expectedDeliveryDate" class="form-input" type="date" formControlName="expectedDeliveryDate" />
      </div>
      <div>
        <label class="form-label" for="warehouseId">Fulfillment warehouse<span class="form-required">*</span></label>
        <select id="warehouseId" class="form-select" formControlName="warehouseId">
          <option value="" disabled>Select a warehouse</option>
          @for (warehouse of data.warehouses; track warehouse.id) {
            <option [value]="warehouse.id">{{ warehouse.name }} ({{ warehouse.code }})</option>
          }
        </select>
      </div>
      <mat-checkbox formControlName="allowBackorder">Allow backorder if stock is short</mat-checkbox>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" (click)="dialogRef.close(null)">Cancel</button>
      <button mat-flat-button color="primary" type="button" [disabled]="form.invalid" (click)="submit()">Convert</button>
    </mat-dialog-actions>
  `,
})
export class ConvertQuotationDialogComponent {
  protected readonly dialogRef = inject(MatDialogRef<ConvertQuotationDialogComponent>);
  protected readonly data = inject<ConvertQuotationDialogData>(MAT_DIALOG_DATA);
  private readonly fb = inject(FormBuilder);

  protected readonly form = this.fb.group({
    orderDate: [new Date().toISOString().slice(0, 10), Validators.required],
    expectedDeliveryDate: [''],
    warehouseId: ['', Validators.required],
    allowBackorder: [false],
  });

  protected submit(): void {
    if (this.form.invalid) return;
    const raw = this.form.getRawValue();
    const result: ConvertSalesQuotationInput = {
      orderDate: raw.orderDate!,
      expectedDeliveryDate: raw.expectedDeliveryDate || undefined,
      warehouseId: raw.warehouseId!,
      allowBackorder: raw.allowBackorder ?? false,
    };
    this.dialogRef.close(result);
  }
}

export function openConvertQuotationDialog(
  dialog: MatDialog,
  data: ConvertQuotationDialogData,
): Observable<ConvertSalesQuotationInput | null> {
  return dialog.open(ConvertQuotationDialogComponent, { data, width: '440px' }).afterClosed();
}
