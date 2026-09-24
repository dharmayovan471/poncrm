import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { SALARY_CALCULATION_TYPES, SALARY_REVISION_REASONS, type SalaryCalculationType, type SalaryRevisionReason } from '@pon/shared';
import { catchError, debounceTime, of, Subject, switchMap } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { extractApiError } from '../../../core/api/api-error.util';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type {
  ResolvedStructureItem,
  SalaryComponent,
  SalaryStructure,
  SalaryStructureDetail,
  StructureLineDraft,
  StructureTotals,
} from '../models/salary.models';
import { SalaryStructureService } from '../services/salary-structure.service';

export interface SalaryStructureDialogData {
  employeeId: string;
  employeeName: string;
  /** The structure in force, when there is one — this becomes a revision of it. */
  current: SalaryStructure | null;
}

const CALC_LABELS: Record<SalaryCalculationType, string> = {
  FIXED: 'Fixed amount',
  PERCENT_OF_BASIC: '% of Basic',
  PERCENT_OF_GROSS: '% of Gross',
  PERCENT_OF_CTC: '% of CTC',
  STATUTORY: 'Statutory (computed at payroll)',
  VARIABLE: 'Variable (entered each month)',
};

const REASON_LABELS: Record<SalaryRevisionReason, string> = {
  INITIAL: 'Initial structure',
  INCREMENT: 'Increment',
  PROMOTION: 'Promotion',
  REVISION: 'Revision',
  DESIGNATION_CHANGE: 'Designation change',
  GRADE_CHANGE: 'Grade change',
  TRANSFER: 'Transfer',
  CORRECTION: 'Correction',
};

/**
 * Builds a new salary structure for an employee (spec §21–22).
 *
 * The form never computes pay. Every change is sent to the preview endpoint and
 * the resolved amounts come back from the server, so what the user approves is
 * arithmetically the same object that gets stored — there is no second
 * implementation of the percentage rules living in the browser.
 */
@Component({
  selector: 'app-salary-structure-dialog',
  imports: [DatePipe, DecimalPipe, FormsModule, MatButtonModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, MoneyPipe],
  templateUrl: './salary-structure-dialog.component.html',
})
export class SalaryStructureDialogComponent {
  protected readonly data = inject<SalaryStructureDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<SalaryStructureDialogComponent, SalaryStructure>);
  private readonly service = inject(SalaryStructureService);

  protected readonly calcTypes = SALARY_CALCULATION_TYPES;
  protected readonly calcLabel = (t: SalaryCalculationType) => CALC_LABELS[t];
  protected readonly reasons = SALARY_REVISION_REASONS.filter((r) => (this.data.current ? r !== 'INITIAL' : r === 'INITIAL'));
  protected readonly reasonLabel = (r: SalaryRevisionReason) => REASON_LABELS[r];
  /** Templates cannot call String.prototype methods, so the test lives here. */
  protected readonly isPercentType = (t: SalaryCalculationType) => t.startsWith('PERCENT_OF_');

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly previewing = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly previewError = signal<string | null>(null);

  protected readonly components = signal<SalaryComponent[]>([]);
  protected readonly lines = signal<StructureLineDraft[]>([]);
  protected readonly resolved = signal<ResolvedStructureItem[]>([]);
  protected readonly totals = signal<StructureTotals | null>(null);

  protected readonly effectiveFrom = signal(this.defaultEffectiveFrom());
  protected readonly reason = signal<SalaryRevisionReason>(this.data.current ? 'INCREMENT' : 'INITIAL');
  protected readonly remarks = signal('');

  /** Components not already on the structure, so the picker cannot duplicate a line. */
  protected readonly available = computed(() => {
    const used = new Set(this.lines().map((l) => l.componentId));
    return this.components().filter((c) => !used.has(c.id));
  });

  protected readonly componentById = computed(() => new Map(this.components().map((c) => [c.id, c])));

  /** The earliest date a revision may start — the day after the current structure began. */
  protected readonly minEffectiveFrom = this.earliestEffectiveFrom();

  /** What the outgoing structure's last day will be, shown so the change is unambiguous. */
  protected readonly closingDate = computed(() => {
    if (!this.data.current || !this.effectiveFrom()) return null;
    const d = new Date(this.effectiveFrom());
    if (Number.isNaN(d.getTime())) return null;
    d.setDate(d.getDate() - 1);
    return d.toISOString().slice(0, 10);
  });

  protected readonly ctcChange = computed(() => {
    const previous = Number(this.data.current?.ctc ?? 0);
    const next = this.totals()?.ctc ?? 0;
    if (!previous || !next) return null;
    return { amount: next - previous, percent: ((next - previous) / previous) * 100 };
  });

  protected readonly canSave = computed(
    () => this.lines().length > 0 && !!this.effectiveFrom() && !!this.totals() && !this.previewing() && !this.saving(),
  );

  private readonly previewTrigger = new Subject<StructureLineDraft[]>();

  constructor() {
    this.previewTrigger
      .pipe(
        debounceTime(350),
        switchMap((items) => {
          this.previewing.set(true);
          // Caught inside the switchMap: an error reaching the outer stream
          // would complete it, and every later keystroke would then silently
          // stop updating the totals.
          return this.service
            .preview(items)
            .pipe(catchError((err: unknown) => of({ failed: extractApiError(err).message })));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        this.previewing.set(false);
        if (!('failed' in res) && res.success) {
          this.previewError.set(null);
          this.resolved.set(res.data.items);
          this.totals.set(res.data.totals);
          return;
        }
        // The totals are cleared rather than left stale — a figure that no
        // longer matches the lines above it is worse than no figure.
        this.resolved.set([]);
        this.totals.set(null);
        this.previewError.set('failed' in res ? res.failed : res.error.message);
      });

    this.service.components().subscribe({
      next: (res) => {
        this.loading.set(false);
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          return;
        }
        this.components.set(res.data.items);
        if (this.data.current) this.seedFromCurrent();
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.loading.set(false);
      },
    });
  }

  /** A revision starts from the current pay, so the user edits rather than retypes. */
  private seedFromCurrent(): void {
    const current = this.data.current;
    if (!current) return;
    this.service.get(current.id).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          return;
        }
        const detail: SalaryStructureDetail = res.data;
        this.lines.set(
          detail.items.map((item) => ({
            componentId: item.componentId,
            calculationType: item.calculationType,
            percentage: item.percentage === null ? null : Number(item.percentage),
            amount: item.amount === null ? null : Number(item.amount),
            displayOrder: item.displayOrder,
          })),
        );
        this.requestPreview();
      },
      error: (err: unknown) => this.errorMessage.set(extractApiError(err).message),
    });
  }

  /** A plain method, not a computed: the `effectiveFrom` signal reads it while initialising. */
  private earliestEffectiveFrom(): string | undefined {
    const current = this.data.current;
    if (!current) return undefined;
    const d = new Date(current.effectiveFrom);
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  }

  private defaultEffectiveFrom(): string {
    // The first of next month — pay changes almost always land on a cycle
    // boundary, and mid-month starts complicate the very first payroll run.
    const d = new Date();
    const firstOfNextMonth = new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString('en-CA');

    // ...unless the current structure already starts on or after that date, in
    // which case the earliest legal revision date wins. Opening on a date the
    // server would reject leaves the dialog describing an impossible change.
    const earliest = this.earliestEffectiveFrom();
    return earliest && earliest > firstOfNextMonth ? earliest : firstOfNextMonth;
  }

  protected addLine(componentId: string): void {
    if (!componentId) return;
    const component = this.componentById().get(componentId);
    if (!component) return;
    this.lines.update((lines) => [
      ...lines,
      {
        componentId,
        // A statutory component is never given an amount here: PF, ESI, PT and
        // TDS are computed by the payroll run against actual wages (§65).
        calculationType: component.isStatutory ? 'STATUTORY' : 'FIXED',
        percentage: null,
        amount: null,
        displayOrder: component.displayOrder || lines.length + 1,
      },
    ]);
    this.requestPreview();
  }

  protected removeLine(index: number): void {
    this.lines.update((lines) => lines.filter((_, i) => i !== index));
    this.requestPreview();
  }

  protected setCalcType(index: number, value: SalaryCalculationType): void {
    this.lines.update((lines) =>
      lines.map((line, i) =>
        i === index
          ? {
              ...line,
              calculationType: value,
              // Clearing the field the new type does not use stops a stale
              // amount being sent alongside a percentage.
              amount: value === 'FIXED' ? line.amount : null,
              percentage: value.startsWith('PERCENT_OF_') ? line.percentage : null,
            }
          : line,
      ),
    );
    this.requestPreview();
  }

  protected setAmount(index: number, value: string): void {
    const amount = value === '' ? null : Number(value);
    this.lines.update((lines) => lines.map((line, i) => (i === index ? { ...line, amount } : line)));
    this.requestPreview();
  }

  protected setPercentage(index: number, value: string): void {
    const percentage = value === '' ? null : Number(value);
    this.lines.update((lines) => lines.map((line, i) => (i === index ? { ...line, percentage } : line)));
    this.requestPreview();
  }

  /**
   * Only complete lines are previewed. A half-typed row would otherwise make
   * the endpoint reject the whole payload and blank the totals while the user
   * is still typing.
   */
  private requestPreview(): void {
    const usable = this.lines().filter((line) => {
      if (line.calculationType === 'FIXED') return line.amount !== null && line.amount >= 0;
      if (line.calculationType.startsWith('PERCENT_OF_')) return line.percentage !== null && line.percentage >= 0;
      return true;
    });
    if (usable.length === 0) {
      this.resolved.set([]);
      this.totals.set(null);
      this.previewError.set(null);
      return;
    }
    this.previewTrigger.next(usable);
  }

  protected resolvedFor(componentId: string): ResolvedStructureItem | undefined {
    return this.resolved().find((r) => r.componentId === componentId);
  }

  protected componentName(componentId: string): string {
    return this.componentById().get(componentId)?.name ?? 'Unknown component';
  }

  protected componentCode(componentId: string): string {
    return this.componentById().get(componentId)?.code ?? '';
  }

  protected isEmployerCost(componentId: string): boolean {
    return this.componentById().get(componentId)?.isEmployerContribution ?? false;
  }

  protected isDeduction(componentId: string): boolean {
    return this.componentById().get(componentId)?.componentType === 'DEDUCTION';
  }

  protected save(): void {
    if (!this.canSave()) return;
    this.saving.set(true);
    this.errorMessage.set(null);
    this.service
      .create({
        employeeId: this.data.employeeId,
        effectiveFrom: this.effectiveFrom(),
        revisionReason: this.reason(),
        remarks: this.remarks().trim() || null,
        items: this.lines().map((line) => ({
          componentId: line.componentId,
          calculationType: line.calculationType,
          percentage: line.percentage,
          amount: line.amount,
          displayOrder: line.displayOrder,
        })),
      })
      .subscribe({
        next: (res) => {
          this.saving.set(false);
          if (!res.success) {
            this.errorMessage.set(res.error.message);
            return;
          }
          this.dialogRef.close(res.data);
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.errorMessage.set(extractApiError(err).message);
        },
      });
  }

  protected cancel(): void {
    this.dialogRef.close();
  }
}
