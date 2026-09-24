import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, of, Subject, switchMap } from 'rxjs';
import { LOAN_INTEREST_METHODS, LOAN_KINDS, type LoanInterestMethod, type LoanKind, type PreviewLoanInput } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type { Employee } from '../models/employee.models';
import type { LoanSchedule } from '../models/loan.models';
import { HrLoanService } from '../services/hr-loan.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface LoanDialogData {
  employees: Employee[];
}

const KIND_LABEL: Record<LoanKind, string> = {
  LOAN: 'Loan — recovered over several months',
  SALARY_ADVANCE: 'Salary advance — recovered in one instalment',
};

const METHOD_LABEL: Record<LoanInterestMethod, string> = {
  NONE: 'No interest',
  FLAT: 'Flat — interest on the original amount for the whole term',
  REDUCING: 'Reducing balance — interest on what is still owed',
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Raises a loan or advance (spec §40).
 *
 * The schedule is the point of the dialog. Flat and reducing-balance interest
 * produce materially different totals for the same headline rate, so the cost
 * is shown before anyone commits — worked out by the server, so the figure seen
 * is the figure stored.
 */
@Component({
  selector: 'app-loan-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, MoneyPipe, AutoCapitalizeDirective],
  templateUrl: './loan-dialog.component.html',
})
export class LoanDialogComponent {
  protected readonly data = inject<LoanDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<LoanDialogComponent, boolean>);
  private readonly service = inject(HrLoanService);

  protected readonly kinds = LOAN_KINDS;
  protected readonly methods = LOAN_INTEREST_METHODS;
  protected readonly months = MONTHS;
  protected readonly kindLabel = (k: LoanKind) => KIND_LABEL[k];
  protected readonly methodLabel = (m: LoanInterestMethod) => METHOD_LABEL[m];

  protected readonly saving = signal(false);
  protected readonly previewing = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly schedule = signal<LoanSchedule | null>(null);
  protected readonly showFullSchedule = signal(false);

  protected readonly employeeId = signal(this.data.employees[0]?.id ?? '');
  protected readonly kind = signal<LoanKind>('LOAN');
  protected readonly principalAmount = signal(0);
  protected readonly interestMethod = signal<LoanInterestMethod>('NONE');
  protected readonly interestRate = signal(0);
  protected readonly tenureMonths = signal(12);
  protected readonly requestDate = signal(today());
  protected readonly firstDeductionYear = signal(nextMonth().year);
  protected readonly firstDeductionMonth = signal(nextMonth().month);
  protected readonly purpose = signal('');

  protected readonly chargesInterest = computed(() => this.interestMethod() !== 'NONE');
  protected readonly isAdvance = computed(() => this.kind() === 'SALARY_ADVANCE');

  /** An advance is settled in one go — the tenure control would only mislead. */
  protected readonly effectiveTenure = computed(() => (this.isAdvance() ? 1 : Number(this.tenureMonths())));

  protected readonly valid = computed(() => {
    if (!this.employeeId() || Number(this.principalAmount()) <= 0) return false;
    if (this.effectiveTenure() < 1) return false;
    if (this.chargesInterest() && Number(this.interestRate()) <= 0) return false;
    if (!this.chargesInterest() && Number(this.interestRate()) > 0) return false;
    return true;
  });

  /** The first few instalments, unless the whole schedule has been asked for. */
  protected readonly visibleInstalments = computed(() => {
    const all = this.schedule()?.instalments ?? [];
    return this.showFullSchedule() ? all : all.slice(0, 3);
  });

  private readonly trigger = new Subject<PreviewLoanInput>();

  constructor() {
    this.trigger
      .pipe(
        debounceTime(300),
        switchMap((body) => {
          this.previewing.set(true);
          // Caught inside, so one failed preview cannot complete the stream and
          // leave every later edit silently un-previewed.
          return this.service.previewSchedule(body).pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        this.previewing.set(false);
        this.schedule.set(res && res.success ? res.data : null);
      });
  }

  protected employeeName(e: Employee): string {
    return `${e.employeeCode} — ${[e.firstName, e.lastName].filter(Boolean).join(' ')}`;
  }

  protected set<T>(target: { set(v: T): void }, value: T): void {
    target.set(value);
    this.requestPreview();
  }

  protected onMethodChange(method: LoanInterestMethod): void {
    this.interestMethod.set(method);
    // Clearing the rate when interest is switched off keeps the two from
    // contradicting each other, which the server would reject anyway.
    if (method === 'NONE') this.interestRate.set(0);
    this.requestPreview();
  }

  protected onKindChange(kind: LoanKind): void {
    this.kind.set(kind);
    if (kind === 'SALARY_ADVANCE') this.tenureMonths.set(1);
    this.requestPreview();
  }

  private requestPreview(): void {
    const principal = Number(this.principalAmount());
    if (principal <= 0 || this.effectiveTenure() < 1) {
      this.schedule.set(null);
      return;
    }
    this.trigger.next({
      principalAmount: principal,
      interestMethod: this.interestMethod(),
      interestRate: Number(this.interestRate()),
      tenureMonths: this.effectiveTenure(),
    });
  }

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    this.service
      .createLoan({
        employeeId: this.employeeId(),
        kind: this.kind(),
        principalAmount: Number(this.principalAmount()),
        interestMethod: this.interestMethod(),
        interestRate: Number(this.interestRate()),
        tenureMonths: this.effectiveTenure(),
        requestDate: this.requestDate(),
        firstDeductionYear: Number(this.firstDeductionYear()),
        firstDeductionMonth: Number(this.firstDeductionMonth()),
        purpose: this.purpose().trim() || null,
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

function today(): string {
  return new Date().toLocaleDateString('en-CA');
}

function nextMonth(): { year: number; month: number } {
  const d = new Date();
  const next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return { year: next.getFullYear(), month: next.getMonth() + 1 };
}
