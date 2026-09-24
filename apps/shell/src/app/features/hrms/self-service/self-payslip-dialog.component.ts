import { Component, computed, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type { SelfPayslipDetail } from '../models/self-service.models';
import { SelfServiceService } from '../services/self-service.service';

export interface SelfPayslipDialogData {
  payslipId: string;
  periodLabel: string;
}

/**
 * One of the employee's own payslips (spec §45).
 *
 * Every figure comes from the payslip's own snapshot rather than from today's
 * components and rates, so an old payslip reads as it was issued — which is the
 * whole reason the snapshot exists.
 */
@Component({
  selector: 'app-self-payslip-dialog',
  imports: [MatDialogModule, MatIconModule, MatProgressSpinnerModule, MoneyPipe],
  templateUrl: './self-payslip-dialog.component.html',
})
export class SelfPayslipDialogComponent {
  protected readonly data = inject<SelfPayslipDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<SelfPayslipDialogComponent, void>);
  private readonly service = inject(SelfServiceService);

  protected readonly loading = signal(true);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly payslip = signal<SelfPayslipDetail | null>(null);

  protected readonly earnings = computed(() => this.payslip()?.items.filter((i) => i.kind === 'EARNING') ?? []);
  protected readonly deductions = computed(() => this.payslip()?.items.filter((i) => i.kind === 'DEDUCTION') ?? []);
  /** Shown separately because it is a cost to the company, not a deduction from pay. */
  protected readonly employer = computed(() => this.payslip()?.items.filter((i) => i.kind === 'EMPLOYER_CONTRIBUTION') ?? []);

  constructor() {
    this.service.payslip(this.data.payslipId).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          return;
        }
        this.payslip.set(res.data);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.errorMessage.set(extractApiError(err).message);
      },
    });
  }

  protected close(): void {
    this.dialogRef.close();
  }
}
