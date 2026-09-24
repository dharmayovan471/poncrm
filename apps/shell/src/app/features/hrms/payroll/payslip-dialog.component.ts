import { Component, computed, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import { DocumentPrintDialogComponent } from '../../../shared/components/document-print/document-print-dialog.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type { PayslipDetail, PayslipItem } from '../models/payroll.models';
import { PayrollService } from '../services/payroll.service';

export interface PayslipDialogData {
  payslipId: string;
  period: string;
}

/**
 * One payslip, line by line (spec §38).
 *
 * Every line carries the rule that produced it — "12% of PF wages 15,000.00,
 * capped at the ceiling" — because that is what turns a query about a payslip
 * into a two-minute answer instead of an afternoon reconstructing the month.
 *
 * Nothing is recomputed here. The figures are read back from the payslip as it
 * was written, which is why an old payslip still reconciles after the salary
 * components and statutory rates behind it have all moved on.
 */
@Component({
  selector: 'app-payslip-dialog',
  imports: [MatDialogModule, MatIconModule, MatProgressSpinnerModule, MoneyPipe],
  templateUrl: './payslip-dialog.component.html',
})
export class PayslipDialogComponent {
  protected readonly data = inject<PayslipDialogData>(MAT_DIALOG_DATA);
  private readonly service = inject(PayrollService);
  private readonly dialog = inject(MatDialog);

  protected readonly loading = signal(true);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly slip = signal<PayslipDetail | null>(null);

  protected readonly earnings = computed(() => this.itemsOf('EARNING'));
  protected readonly deductions = computed(() => this.itemsOf('DEDUCTION'));
  protected readonly employerCosts = computed(() => this.itemsOf('EMPLOYER_CONTRIBUTION'));

  /** True when loss of pay actually reduced something, so the column earns its place. */
  protected readonly hasProRating = computed(() =>
    this.slip()?.items.some((i) => Number(i.fullAmount) !== Number(i.amount)) ?? false,
  );

  /**
   * Set when more days were payable than the basis divides by.
   *
   * A 31-day month on a fixed-30 basis reads as "31.00 / 30.00", which looks
   * like a mistake until you know pay is capped at one month. Saying so is
   * cheaper than fielding the question.
   */
  protected readonly cappedNote = computed(() => {
    const s = this.slip();
    if (!s) return null;
    const payable = Number(s.payableDays);
    const basis = Number(s.payrollDays);
    if (!(payable > basis)) return null;
    return `${payable} days were payable against a ${basis}-day basis, so pay is capped at one full month. Extra days are claimed as overtime.`;
  });

  constructor() {
    this.service.payslip(this.data.payslipId).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          return;
        }
        this.slip.set(res.data);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.errorMessage.set(extractApiError(err).message);
      },
    });
  }

  private itemsOf(kind: PayslipItem['kind']): PayslipItem[] {
    return (this.slip()?.items ?? []).filter((i) => i.kind === kind);
  }

  /** The account number, shown with only the last four digits. */
  protected maskedAccount(): string {
    const account = this.slip()?.bankAccountNumber;
    if (!account) return '—';
    return account.length <= 4 ? account : `${'•'.repeat(Math.max(0, account.length - 4))}${account.slice(-4)}`;
  }

  protected minutesLabel(minutes: number): string {
    if (minutes <= 0) return '—';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
  }

  /**
   * Prints through the template engine (§22/§30).
   *
   * Opens the same template chooser every other document uses, so a payslip
   * prints on the tenant's own layout and the version used is stamped onto it —
   * a reprint next year reproduces what the employee was given.
   */
  protected printWithTemplate(): void {
    const s = this.slip();
    if (!s) return;
    this.dialog.open(DocumentPrintDialogComponent, {
      width: '560px',
      data: {
        documentType: 'PAYSLIP',
        documentId: s.id,
        documentNumber: s.documentNumber ?? s.employeeCode,
        stampedVersionId: s.templateVersionId ?? null,
      },
    });
  }
}
