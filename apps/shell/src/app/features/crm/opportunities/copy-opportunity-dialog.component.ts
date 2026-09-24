import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { Observable } from 'rxjs';

import type { Customer, CustomerDivision } from '../models/customer.models';
import { CustomerDivisionService, CustomerService } from '../services/customer.service';

export interface CopyOpportunityDialogData {
  opportunityName: string;
  opportunityNumber: string;
  /** So the dialog can warn when the same customer is picked back. */
  sourceCustomerId: string | null;
  requirementCount: number;
}

export interface CopyOpportunityResult {
  customerId: string;
  divisionId?: string;
  opportunityName?: string;
  expectedClosingDate?: string;
  copyAnswers: boolean;
}

/**
 * Copies an enquiry's requirements to a DIFFERENT customer. The source deal
 * is only read — this always creates a new one, so the original enquiry and
 * everything raised against it are untouched.
 */
@Component({
  selector: 'app-copy-opportunity-dialog',
  imports: [FormsModule, MatButtonModule, MatDialogModule, MatProgressSpinnerModule],
  template: `
    <h2 mat-dialog-title>Copy enquiry to another customer</h2>
    <mat-dialog-content>
      <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
        Creates a new enquiry carrying {{ data.requirementCount }} requirement line{{ data.requirementCount === 1 ? '' : 's' }}
        from {{ data.opportunityNumber }}. The original enquiry and its history are left exactly as they are.
      </p>

      <label class="form-label" for="copyCustomer">Customer<span class="form-required">*</span></label>
      @if (loadingCustomers()) {
        <div class="flex items-center gap-2 py-2 text-sm text-gray-500">
          <mat-spinner diameter="16" />
          Loading customers...
        </div>
      } @else {
        <select id="copyCustomer" class="form-select" [ngModel]="customerId()" (ngModelChange)="onCustomerChanged($event)">
          <option value="">Select a customer</option>
          @for (customer of customers(); track customer.id) {
            <option [value]="customer.id">{{ customer.customerName }}</option>
          }
        </select>
      }
      @if (customerId() && customerId() === data.sourceCustomerId) {
        <p class="form-helper text-amber-600 dark:text-amber-400">
          That is the same customer this enquiry already belongs to. To continue the existing enquiry instead, use Re-open.
        </p>
      }

      @if (divisions().length > 0) {
        <label class="form-label mt-3" for="copyDivision">Division<span class="form-required">*</span></label>
        <select id="copyDivision" class="form-select" [ngModel]="divisionId()" (ngModelChange)="divisionId.set($event)">
          <option value="">Select a division</option>
          @for (division of divisions(); track division.id) {
            <option [value]="division.id">{{ division.divisionName }}</option>
          }
        </select>
      }

      <label class="form-label mt-3" for="copyName">Enquiry name</label>
      <input
        id="copyName"
        class="form-input"
        [placeholder]="data.opportunityName"
        [ngModel]="opportunityName()"
        (ngModelChange)="opportunityName.set($event)"
      />
      <p class="form-helper">Blank reuses the original name.</p>

      <label class="form-label mt-3" for="copyClose">Expected close</label>
      <input id="copyClose" type="date" class="form-input" [ngModel]="expectedClosingDate()" (ngModelChange)="expectedClosingDate.set($event)" />

      <label class="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" [ngModel]="copyAnswers()" (ngModelChange)="copyAnswers.set($event)" />
        Copy the answered requirement questionnaires too
      </label>
      <p class="form-helper">
        Attachments and feasibility verdicts are not copied — those belong to the original customer's own assessment.
      </p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button type="button" class="btn-secondary" (click)="cancel()">Cancel</button>
      <button type="button" class="btn-primary" [disabled]="!canConfirm()" (click)="confirm()">Copy enquiry</button>
    </mat-dialog-actions>
  `,
})
export class CopyOpportunityDialogComponent {
  protected readonly data = inject<CopyOpportunityDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<CopyOpportunityDialogComponent, CopyOpportunityResult | null>);
  private readonly customerService = inject(CustomerService);
  private readonly divisionService = inject(CustomerDivisionService);

  protected readonly customers = signal<Customer[]>([]);
  protected readonly divisions = signal<CustomerDivision[]>([]);
  protected readonly loadingCustomers = signal(true);

  protected readonly customerId = signal('');
  protected readonly divisionId = signal('');
  protected readonly opportunityName = signal('');
  protected readonly expectedClosingDate = signal('');
  protected readonly copyAnswers = signal(true);

  constructor() {
    this.customerService.list({ pageSize: 200 }).subscribe({
      next: (res) => {
        this.loadingCustomers.set(false);
        if (res.success) this.customers.set(res.data.items);
      },
      error: () => this.loadingCustomers.set(false),
    });
  }

  /** A division belongs to one customer, so switching customer invalidates it. */
  protected onCustomerChanged(customerId: string): void {
    this.customerId.set(customerId);
    this.divisionId.set('');
    this.divisions.set([]);
    if (!customerId) return;
    this.divisionService.list({ customerId, isActive: true, pageSize: 200 }).subscribe({
      next: (res) => {
        if (res.success) this.divisions.set(res.data.items);
      },
      error: () => undefined,
    });
  }

  /** The server enforces the same rule; this just stops an obviously-doomed submit. */
  protected canConfirm(): boolean {
    if (!this.customerId()) return false;
    return this.divisions().length === 0 || Boolean(this.divisionId());
  }

  protected cancel(): void {
    this.ref.close(null);
  }

  protected confirm(): void {
    if (!this.canConfirm()) return;
    this.ref.close({
      customerId: this.customerId(),
      divisionId: this.divisionId() || undefined,
      opportunityName: this.opportunityName().trim() || undefined,
      expectedClosingDate: this.expectedClosingDate() || undefined,
      copyAnswers: this.copyAnswers(),
    });
  }
}

export function copyOpportunityDialog(dialog: MatDialog, data: CopyOpportunityDialogData): Observable<CopyOpportunityResult | null> {
  return dialog.open(CopyOpportunityDialogComponent, { data, width: '520px' }).afterClosed();
}
