import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import type { EmployeeLoan } from '../models/loan.models';
import { HrLoanService } from '../services/hr-loan.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface RepaymentDialogData {
  loan: EmployeeLoan;
}

const SOURCE_LABEL = {
  MANUAL: 'Repayment — the employee paid it back',
  SETTLEMENT: 'Settlement — cleared on exit or by agreement',
  WAIVER: 'Waiver — the company is writing it off',
} as const;

type RepaymentSource = keyof typeof SOURCE_LABEL;

/**
 * Records a repayment made outside payroll (spec §40).
 *
 * A waiver is included deliberately: writing a loan off is a real decision
 * somebody makes, and recording it as a waiver rather than a payment keeps the
 * trail honest about where the money went.
 */
@Component({
  selector: 'app-repayment-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './repayment-dialog.component.html',
})
export class RepaymentDialogComponent {
  protected readonly data = inject<RepaymentDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<RepaymentDialogComponent, boolean>);
  private readonly service = inject(HrLoanService);

  protected readonly sources = Object.keys(SOURCE_LABEL) as RepaymentSource[];
  protected readonly sourceLabel = (s: RepaymentSource) => SOURCE_LABEL[s];

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly outstanding = Number(this.data.loan.outstandingPrincipal);

  protected readonly amount = signal(this.outstanding);
  protected readonly repaymentDate = signal(new Date().toLocaleDateString('en-CA'));
  protected readonly source = signal<RepaymentSource>('MANUAL');
  protected readonly notes = signal('');

  /** Templates cannot call `Number`, so the coercion lives here. */
  protected readonly enteredAmount = computed(() => Number(this.amount()));
  protected readonly exceedsOutstanding = computed(() => this.enteredAmount() > this.outstanding);
  protected readonly remaining = computed(() => Math.round((this.outstanding - this.enteredAmount()) * 100) / 100);
  protected readonly clearsLoan = computed(() => this.remaining() <= 0);
  protected readonly isWaiver = computed(() => this.source() === 'WAIVER');

  protected readonly valid = computed(() => {
    const value = Number(this.amount());
    return value > 0 && value <= this.outstanding && (!this.isWaiver() || this.notes().trim().length > 0);
  });

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    this.service
      .recordRepayment(this.data.loan.id, {
        amount: Number(this.amount()),
        repaymentDate: this.repaymentDate(),
        source: this.source(),
        notes: this.notes().trim() || null,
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
