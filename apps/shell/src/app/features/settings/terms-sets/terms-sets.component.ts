import { Component, computed, inject, signal } from '@angular/core';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { createTermsSetSchema } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { HasPermissionDirective } from '../../../core/auth/has-permission.directive';
import type { TermsSet } from '../../sales/models/sales.models';
import { TermsSetService } from '../../sales/services/sales.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type Kind = 'STANDARD' | 'SPECIAL';

/**
 * The documents these sets can be attached to. Deliberately a short list
 * rather than the full DOCUMENT_TYPES vocabulary — only sales documents print
 * a terms block today, and offering the rest would imply support that does
 * not exist.
 */
const DOCUMENT_TYPES = [
  { value: 'SALES_QUOTATION', label: 'Sales Quotation' },
  { value: 'SALE_ORDER', label: 'Sale Order' },
] as const;

/**
 * Manages the reusable Terms & Conditions wording. A document that uses a set
 * copies its text, so editing here never rewrites terms on a quotation
 * already sent — the warning shown on the form says so plainly.
 */
@Component({
  selector: 'app-terms-sets',
  imports: [ReactiveFormsModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    BreadcrumbComponent,
    HasPermissionDirective, AutoCapitalizeDirective],
  templateUrl: './terms-sets.component.html',
})
export class TermsSetsComponent {
  private readonly fb = inject(FormBuilder);
  private readonly service = inject(TermsSetService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  protected readonly documentTypes = DOCUMENT_TYPES;
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly sets = signal<TermsSet[]>([]);
  protected readonly documentType = signal<string>('SALES_QUOTATION');
  /** The set open in the editor — null when creating a new one, undefined when the editor is closed. */
  protected readonly editing = signal<TermsSet | null | undefined>(undefined);

  protected readonly standardSets = computed(() => this.sets().filter((s) => s.kind === 'STANDARD'));
  protected readonly specialSets = computed(() => this.sets().filter((s) => s.kind === 'SPECIAL'));

  protected readonly form: FormGroup = this.fb.group({
    kind: ['STANDARD' as Kind, Validators.required],
    documentType: ['SALES_QUOTATION', Validators.required],
    name: ['', Validators.required],
    description: [''],
    isDefault: [false],
    isActive: [true],
    clauses: this.fb.array([]),
    terms: this.fb.array([]),
  });

  protected get clauses(): FormArray {
    return this.form.get('clauses') as FormArray;
  }
  protected get terms(): FormArray {
    return this.form.get('terms') as FormArray;
  }
  protected get kind(): Kind {
    return this.form.get('kind')?.value as Kind;
  }

  protected fieldError = fieldError;

  constructor() {
    this.load();
  }

  protected onDocumentTypeChange(value: string): void {
    this.documentType.set(value);
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.service.list({ documentType: this.documentType(), pageSize: 100 }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.sets.set(res.data.items);
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected addClause(text = ''): void {
    this.clauses.push(this.fb.control(text, Validators.required));
  }
  protected removeClause(index: number): void {
    this.clauses.removeAt(index);
  }
  protected addTerm(label = '', value = ''): void {
    this.terms.push(this.fb.group({ label: [label, Validators.required], value: [value] }));
  }
  protected removeTerm(index: number): void {
    this.terms.removeAt(index);
  }

  /** Reorders a clause, since the printed list is numbered and order is meaning. */
  protected moveClause(index: number, delta: number): void {
    const target = index + delta;
    if (target < 0 || target >= this.clauses.length) return;
    const control = this.clauses.at(index);
    this.clauses.removeAt(index);
    this.clauses.insert(target, control);
  }

  protected startCreate(kind: Kind): void {
    this.form.reset({ kind, documentType: this.documentType(), name: '', description: '', isDefault: false, isActive: true });
    this.clauses.clear();
    this.terms.clear();
    if (kind === 'STANDARD') this.addClause();
    else this.addTerm();
    this.editing.set(null);
  }

  protected startEdit(set: TermsSet): void {
    this.form.reset({
      kind: set.kind,
      documentType: set.documentType,
      name: set.name,
      description: set.description ?? '',
      isDefault: set.isDefault,
      isActive: set.isActive,
    });
    this.clauses.clear();
    for (const clause of set.clauses) this.addClause(clause);
    this.terms.clear();
    for (const term of set.terms) this.addTerm(term.label, term.value);
    this.editing.set(set);
  }

  protected cancelEdit(): void {
    this.editing.set(undefined);
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      kind: raw['kind'],
      documentType: raw['documentType'],
      name: raw['name'],
      isDefault: !!raw['isDefault'],
      isActive: !!raw['isActive'],
      sortOrder: 0,
      clauses: (raw['clauses'] as string[]).filter(Boolean),
      terms: (raw['terms'] as Array<Record<string, string>>).filter((t) => t['label']),
    };
    if (raw['description']) payload['description'] = raw['description'];

    const validation = zodValidate(createTermsSetSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(validation.fieldErrors['clauses']?.[0] ?? validation.fieldErrors['terms']?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }

    const existing = this.editing();
    this.saving.set(true);
    // Kind and document type are fixed once created — a set changing either
    // would silently detach from the documents that expect it there.
    const request = existing
      ? this.service.update(existing.id, {
          name: validation.data.name,
          description: validation.data.description,
          clauses: validation.data.clauses,
          terms: validation.data.terms,
          isDefault: validation.data.isDefault,
          isActive: validation.data.isActive,
        })
      : this.service.create(validation.data);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(existing ? 'Terms set updated.' : 'Terms set created.');
          this.editing.set(undefined);
          this.load();
        } else {
          applyZodErrors(this.form, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        const apiError = extractApiError(err);
        applyZodErrors(this.form, apiError.fieldErrors);
        this.toast.error(apiError.message);
      },
    });
  }

  protected remove(set: TermsSet): void {
    confirmDialog(this.dialog, {
      title: `Delete ${set.name}?`,
      message: 'Documents already using this wording keep their own copy and are unaffected.',
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.service.delete(set.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success(res.data.message);
            this.load();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }
}
