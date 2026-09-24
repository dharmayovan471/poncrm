import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { StatutoryTypeCode } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import type { StatutoryRate, StatutorySlab } from '../models/payroll.models';
import { PayrollService } from '../services/payroll.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface StatutoryRateDialogData {
  statutoryType: StatutoryTypeCode;
  stateCode: string | null;
  /** The rate in force, if any — the new one supersedes it. */
  current: StatutoryRate | null;
}

const TYPE_LABEL: Record<StatutoryTypeCode, string> = {
  PF: 'Provident Fund',
  ESI: 'Employees’ State Insurance',
  PT: 'Professional Tax',
  TDS: 'Income Tax (TDS)',
  LWF: 'Labour Welfare Fund',
};

/**
 * Records a statutory rate (spec §31).
 *
 * Deliberately empty on open. These figures are legislation, and inventing a
 * plausible default would be worse than asking — somebody would accept it, and
 * a wrong statutory deduction is not a bug anyone notices quickly.
 *
 * A rate is never edited: the new one supersedes the old from its effective
 * date, and the old is kept so payslips issued under it still reconcile.
 */
@Component({
  selector: 'app-statutory-rate-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './statutory-rate-dialog.component.html',
})
export class StatutoryRateDialogComponent {
  protected readonly data = inject<StatutoryRateDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<StatutoryRateDialogComponent, boolean>);
  private readonly service = inject(PayrollService);

  protected readonly typeLabel = TYPE_LABEL[this.data.statutoryType];
  protected readonly type = this.data.statutoryType;

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly effectiveFrom = signal(this.defaultEffectiveFrom());
  protected readonly stateCode = signal(this.data.stateCode ?? '');
  protected readonly employeeRate = signal<number | null>(null);
  protected readonly employerRate = signal<number | null>(null);
  protected readonly wageCeiling = signal<number | null>(null);
  protected readonly capAtCeiling = signal(true);
  protected readonly eligibilityCeiling = signal<number | null>(null);
  protected readonly standardDeduction = signal<number | null>(null);
  protected readonly rounding = signal(1);
  protected readonly notes = signal('');
  protected readonly slabs = signal<StatutorySlab[]>([]);
  protected readonly monthOverrides = signal<{ month: number; amount: number }[]>([]);

  /** Which fields this kind of deduction actually uses. */
  protected readonly usesPercentage = computed(() => this.type === 'PF' || this.type === 'ESI');
  protected readonly usesSlabs = computed(() => this.type === 'PT' || this.type === 'TDS');
  protected readonly usesMonthOverrides = computed(() => this.type === 'PT' || this.type === 'LWF');

  /** A revision must start after the rate it replaces. */
  protected readonly minEffectiveFrom = computed(() => {
    const current = this.data.current;
    if (!current) return undefined;
    const d = new Date(`${current.effectiveFrom}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  });

  protected readonly closingDate = computed(() => {
    if (!this.data.current || !this.effectiveFrom()) return null;
    const d = new Date(`${this.effectiveFrom()}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  });

  /** Bands must not overlap, and only the last may be open-ended. */
  protected readonly slabProblem = computed(() => {
    const bands = [...this.slabs()].sort((a, b) => a.fromAmount - b.fromAmount);
    for (let i = 1; i < bands.length; i += 1) {
      const previous = bands[i - 1]!;
      const current = bands[i]!;
      if (previous.toAmount === null) return 'An open-ended band must be the last one.';
      if (current.fromAmount <= previous.toAmount) {
        return `Bands overlap: ${previous.fromAmount}–${previous.toAmount} and ${current.fromAmount}–${current.toAmount ?? 'above'}.`;
      }
    }
    return null;
  });

  protected readonly valid = computed(() => {
    if (!this.effectiveFrom()) return false;
    if (this.usesPercentage() && (this.employeeRate() === null || Number(this.employeeRate()) < 0)) return false;
    if (this.usesSlabs() && this.slabs().length === 0 && this.monthOverrides().length === 0) return false;
    if (this.slabProblem()) return false;
    return true;
  });

  private defaultEffectiveFrom(): string {
    const earliest = this.data.current
      ? new Date(new Date(`${this.data.current.effectiveFrom}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10)
      : null;
    const firstOfNextMonth = (() => {
      const d = new Date();
      return new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1)).toISOString().slice(0, 10);
    })();
    return earliest && earliest > firstOfNextMonth ? earliest : firstOfNextMonth;
  }

  protected addSlab(): void {
    const last = this.slabs()[this.slabs().length - 1];
    const from = last?.toAmount === null || last?.toAmount === undefined ? 0 : last.toAmount + 1;
    this.slabs.update((s) => [...s, { fromAmount: from, toAmount: null, amount: 0 }]);
  }

  protected removeSlab(index: number): void {
    this.slabs.update((s) => s.filter((_, i) => i !== index));
  }

  protected setSlab(index: number, field: keyof StatutorySlab, value: string): void {
    this.slabs.update((all) =>
      all.map((slab, i) => {
        if (i !== index) return slab;
        // An empty upper bound means "and above", which is a real value here.
        if (field === 'toAmount') return { ...slab, toAmount: value === '' ? null : Number(value) };
        return { ...slab, [field]: value === '' ? undefined : Number(value) };
      }),
    );
  }

  protected addMonthOverride(): void {
    this.monthOverrides.update((m) => [...m, { month: 1, amount: 0 }]);
  }

  protected removeMonthOverride(index: number): void {
    this.monthOverrides.update((m) => m.filter((_, i) => i !== index));
  }

  protected setMonthOverride(index: number, field: 'month' | 'amount', value: string): void {
    this.monthOverrides.update((all) => all.map((o, i) => (i === index ? { ...o, [field]: Number(value) } : o)));
  }

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    const overrides: Record<string, number> = {};
    for (const o of this.monthOverrides()) overrides[String(o.month)] = Number(o.amount);

    this.service
      .createRate({
        statutoryType: this.type,
        // PT and LWF vary by state; PF and ESI do not, so the field is not sent.
        stateCode: this.usesMonthOverrides() || this.type === 'PT' ? this.stateCode().trim() || null : null,
        effectiveFrom: this.effectiveFrom(),
        employeeRate: this.usesPercentage() ? Number(this.employeeRate()) : null,
        employerRate: this.employerRate() === null ? null : Number(this.employerRate()),
        wageCeiling: this.wageCeiling() === null ? null : Number(this.wageCeiling()),
        capAtCeiling: this.capAtCeiling(),
        eligibilityCeiling: this.eligibilityCeiling() === null ? null : Number(this.eligibilityCeiling()),
        slabs: this.usesSlabs() ? this.slabs() : [],
        monthOverrides: overrides,
        standardDeduction: this.standardDeduction() === null ? null : Number(this.standardDeduction()),
        rounding: Number(this.rounding()),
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
