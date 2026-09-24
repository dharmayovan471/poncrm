import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type { ComputedSettlement, ExitDetail } from '../models/exit.models';
import { HrExitService } from '../services/exit.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface SettlementDialogData {
  exit: ExitDetail;
  employeeName: string;
  employeeCode: string;
}

/**
 * Works out the full and final settlement (spec §44).
 *
 * Everything the module already knows is derived: salary for the days payroll
 * has not covered, leave at whatever the ledger says is left, loans at whatever
 * the repayment trail says is outstanding, claims approved but never paid, and
 * notice recovered when notice was short.
 *
 * Gratuity and bonus are typed in rather than computed, because the eligibility
 * rule and the formula differ by jurisdiction and by how a company counts
 * service — a number invented from an assumption nobody stated would be worse
 * than an empty box.
 */
@Component({
  selector: 'app-settlement-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, MoneyPipe, AutoCapitalizeDirective],
  templateUrl: './settlement-dialog.component.html',
})
export class SettlementDialogComponent {
  protected readonly data = inject<SettlementDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<SettlementDialogComponent, boolean>);
  private readonly service = inject(HrExitService);

  protected readonly computing = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly result = signal<ComputedSettlement | null>(null);

  protected readonly gratuityAmount = signal(0);
  protected readonly bonusAmount = signal(0);
  protected readonly leaveEncashmentDays = signal<number | null>(null);
  protected readonly otherEarnings = signal(0);
  protected readonly otherEarningsLabel = signal('');
  protected readonly otherDeductions = signal(0);
  protected readonly otherDeductionsLabel = signal('');
  protected readonly remarks = signal('');

  protected readonly blocked = computed(() => this.data.exit.clearance.filter((c) => c.status === 'BLOCKED'));
  protected readonly pending = computed(() => this.data.exit.clearance.filter((c) => c.status === 'PENDING'));
  protected readonly pendingNames = computed(() => this.pending().map((c) => c.department).join(', '));

  protected readonly earnings = computed(() => this.result()?.items.filter((i) => i.isEarning) ?? []);
  protected readonly deductions = computed(() => this.result()?.items.filter((i) => !i.isEarning) ?? []);

  /** Negative when what is recovered outweighs what is owed — the employee owes the company. */
  protected readonly owesCompany = computed(() => Number(this.result()?.netPayable ?? 0) < 0);

  constructor() {
    this.compute();
  }

  protected compute(): void {
    if (this.computing()) return;
    this.computing.set(true);
    this.errorMessage.set(null);

    const days = this.leaveEncashmentDays();
    this.service
      .computeSettlement(this.data.exit.id, {
        gratuityAmount: Number(this.gratuityAmount()) || 0,
        bonusAmount: Number(this.bonusAmount()) || 0,
        leaveEncashmentDays: days === null || days === undefined ? undefined : Number(days),
        otherEarnings: Number(this.otherEarnings()) || 0,
        otherEarningsLabel: this.otherEarningsLabel().trim() || null,
        otherDeductions: Number(this.otherDeductions()) || 0,
        otherDeductionsLabel: this.otherDeductionsLabel().trim() || null,
        remarks: this.remarks().trim() || null,
      })
      .subscribe({
        next: (res) => {
          this.computing.set(false);
          if (!res.success) {
            this.errorMessage.set(res.error.message);
            return;
          }
          this.result.set(res.data);
          // The default is whatever the ledger allowed, so the box shows what was used.
          if (this.leaveEncashmentDays() === null) this.leaveEncashmentDays.set(Number(res.data.leaveEncashmentDays));
        },
        error: (err: unknown) => {
          this.computing.set(false);
          this.errorMessage.set(extractApiError(err).message);
        },
      });
  }

  protected done(): void {
    this.dialogRef.close(!!this.result());
  }
}
