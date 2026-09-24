import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { FormBuilder, ReactiveFormsModule, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import {
  NUMBER_PATTERN_COMPONENTS,
  NUMBER_SEPARATORS,
  upsertDocumentNumberConfigSchema,
  type DocumentType,
  type NumberPatternComponent,
} from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { FinancialYearService } from '../services/financial-year.service';
import { DocumentNumberConfigService } from '../services/document-number-config.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

const COMPONENT_LABELS: Record<NumberPatternComponent, string> = {
  PREFIX: 'Prefix',
  CUSTOMER_CODE: 'Customer Code',
  DIVISION_CODE: 'Division Code',
  FINANCIAL_YEAR: 'Financial Year',
  RUNNING_NUMBER: 'Running Number',
};

type LoadState = 'loading' | 'ready' | 'error';

/** Item 10's Pattern Builder + item 13's live preview, editing one document type's numbering rule. */
@Component({
  selector: 'app-document-number-form',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, DragDropModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './document-number-form.component.html',
})
export class DocumentNumberFormComponent {
  private readonly configService = inject(DocumentNumberConfigService);
  private readonly financialYearService = inject(FinancialYearService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly docType = this.route.snapshot.paramMap.get('docType') as DocumentType;
  protected readonly allComponents = NUMBER_PATTERN_COMPONENTS;
  protected readonly separators = NUMBER_SEPARATORS;
  protected readonly componentLabels = COMPONENT_LABELS;

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly currentFyDescription = signal<string | null>(null);

  /** The ordered pattern — the one piece of form state that isn't a plain FormControl, since order itself is the thing being edited. */
  protected readonly pattern = signal<NumberPatternComponent[]>(['PREFIX', 'RUNNING_NUMBER']);

  protected readonly form: FormGroup = this.fb.group({
    prefix: [''],
    includeCustomerCode: [false],
    includeDivisionCode: [false],
    includeFinancialYear: [false],
    separator: ['/'],
    startingNumber: [1],
    numberPadding: [5],
    resetType: ['CONTINUOUS' as 'YEARLY' | 'CONTINUOUS'],
    isActive: [true],
  });

  protected readonly availableToAdd = computed(() => this.allComponents.filter((c) => !this.pattern().includes(c)));

  /** Bridges the reactive form into the signal graph — a `computed()` reading `form.getRawValue()` directly would never re-run on a keystroke, since form value changes aren't a tracked signal on their own. */
  private readonly formValue = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  protected readonly preview = computed(() => {
    const raw = this.formValue();
    const parts = this.pattern()
      .map((c) => {
        if (c === 'PREFIX') return raw.prefix || '';
        if (c === 'CUSTOMER_CODE') return raw.includeCustomerCode ? 'SAMPLE-CUSTOMER' : '';
        if (c === 'DIVISION_CODE') return raw.includeDivisionCode ? 'SAMPLE-DIV' : '';
        if (c === 'FINANCIAL_YEAR') return raw.includeFinancialYear ? (this.currentFyDescription() ?? '25-26') : '';
        if (c === 'RUNNING_NUMBER') return String(raw.startingNumber || 1).padStart(raw.numberPadding || 1, '0');
        return '';
      })
      .filter((p) => p !== '');
    return parts.join(raw.separator || '/');
  });

  constructor() {
    this.financialYearService.list({ isActive: true, pageSize: 200 }).subscribe({
      next: (res) => {
        if (res.success) this.currentFyDescription.set(res.data.items.find((fy) => fy.isCurrent)?.description ?? null);
      },
      error: () => undefined,
    });
    this.load();
  }

  protected fieldError = fieldError;
  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  private load(): void {
    this.state.set('loading');
    this.configService.get(this.docType).subscribe({
      next: (res) => {
        if (res.success) {
          this.applyConfig(res.data);
          this.state.set('ready');
        } else if (res.error.code === 'NOT_FOUND') {
          // Nothing saved yet — start from sensible defaults, prefix pre-filled from the pattern already shown on the list page.
          this.state.set('ready');
        } else {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
        }
      },
      error: (err: unknown) => {
        const info = extractApiError(err);
        if (info.status === 404) {
          this.state.set('ready');
          return;
        }
        this.errorMessage.set(info.message);
        this.state.set('error');
      },
    });
  }

  private applyConfig(config: { prefix: string; includeCustomerCode: boolean; includeDivisionCode: boolean; includeFinancialYear: boolean; separator: string; startingNumber: number; numberPadding: number; resetType: string; patternComponents: unknown; isActive: boolean }): void {
    this.form.patchValue({
      prefix: config.prefix,
      includeCustomerCode: config.includeCustomerCode,
      includeDivisionCode: config.includeDivisionCode,
      includeFinancialYear: config.includeFinancialYear,
      separator: config.separator,
      startingNumber: config.startingNumber,
      numberPadding: config.numberPadding,
      resetType: config.resetType,
      isActive: config.isActive,
    });
    this.pattern.set(config.patternComponents as NumberPatternComponent[]);
  }

  protected addComponent(component: NumberPatternComponent): void {
    if (component === 'CUSTOMER_CODE') this.form.patchValue({ includeCustomerCode: true });
    if (component === 'DIVISION_CODE') this.form.patchValue({ includeDivisionCode: true });
    if (component === 'FINANCIAL_YEAR') this.form.patchValue({ includeFinancialYear: true });
    this.pattern.update((list) => [...list, component]);
  }

  protected removeComponent(index: number): void {
    const component = this.pattern()[index];
    this.pattern.update((list) => list.filter((_, i) => i !== index));
    if (component === 'CUSTOMER_CODE') this.form.patchValue({ includeCustomerCode: false });
    if (component === 'DIVISION_CODE') this.form.patchValue({ includeDivisionCode: false });
    if (component === 'FINANCIAL_YEAR') this.form.patchValue({ includeFinancialYear: false });
  }

  protected moveComponent(index: number, direction: -1 | 1): void {
    const target = index + direction;
    const list = [...this.pattern()];
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target]!, list[index]!];
    this.pattern.set(list);
  }

  /** Desktop/touch drag reorder — `moveComponent` above remains as the keyboard/mobile fallback, both operating on the same `pattern` signal so neither path can drop a form value. */
  protected onPatternDrop(event: CdkDragDrop<NumberPatternComponent[]>): void {
    const list = [...this.pattern()];
    moveItemInArray(list, event.previousIndex, event.currentIndex);
    this.pattern.set(list);
  }

  protected submit(): void {
    const raw = this.form.getRawValue();
    const payload = { ...raw, patternComponents: this.pattern() };

    const validation = zodValidate(upsertDocumentNumberConfigSchema, payload);
    if (!validation.success) {
      this.toast.error(Object.values(validation.fieldErrors)[0]?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }

    this.saving.set(true);
    this.configService.upsert(this.docType, validation.data).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`${this.docType} numbering configuration saved.`);
          void this.router.navigate(['/settings/document-numbering']);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected cancel(): void {
    void this.router.navigate(['/settings/document-numbering']);
  }
}
