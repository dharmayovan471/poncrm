import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { createFinancialYearSchema, updateFinancialYearSchema, PERMISSIONS, type PermissionCode } from '@pon/shared';
import { Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { FinancialYear } from '../models/financial-year.models';
import { FinancialYearService } from '../services/financial-year.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

/** Financial Year Master — one page, inline add/edit form + table (mirrors the CRM masters pattern for a small admin list). */
@Component({
  selector: 'app-financial-year-list',
  imports: [DatePipe, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './financial-year-list.component.html',
})
export class FinancialYearListComponent {
  private readonly financialYearService = inject(FinancialYearService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();
  private readonly permissions = inject(PermissionService);

  protected readonly P = PERMISSIONS;
  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly searchTerm = signal('');
  protected readonly rows = signal<FinancialYear[]>([]);
  protected readonly total = signal(0);

  /** Null when creating, the row id when editing; undefined means the panel is closed. */
  protected readonly editing = signal<string | null | undefined>(undefined);
  protected readonly saving = signal(false);

  protected readonly form: FormGroup = this.fb.group({
    name: [''],
    description: [''],
    startDate: [''],
    endDate: [''],
    isCurrent: [false],
    isActive: [true],
  });

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.load());
    this.load();
  }

  protected fieldError = fieldError;
  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  protected onSearchInput(value: string): void {
    this.searchTerm.set(value);
    this.searchInput$.next(value);
  }

  protected load(): void {
    this.state.set('loading');
    this.financialYearService.list({ search: this.searchTerm() || undefined, pageSize: 200 }).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.rows.set(res.data.items);
        this.total.set(res.data.total);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected startCreate(): void {
    this.form.reset({ name: '', description: '', startDate: '', endDate: '', isCurrent: false, isActive: true });
    applyZodErrors(this.form, undefined);
    this.editing.set(null);
  }

  protected startEdit(row: FinancialYear): void {
    this.form.reset({
      name: row.name,
      description: row.description,
      startDate: row.startDate.slice(0, 10),
      endDate: row.endDate.slice(0, 10),
      isCurrent: row.isCurrent,
      isActive: row.isActive,
    });
    applyZodErrors(this.form, undefined);
    this.editing.set(row.id);
  }

  protected cancelEdit(): void {
    this.editing.set(undefined);
  }

  protected submit(): void {
    const raw = this.form.getRawValue();
    const id = this.editing();

    if (id) {
      // Update never changes isCurrent — that's exclusively the "Set Current" action, kept a deliberate single-purpose control.
      const payload = { name: raw.name, description: raw.description, startDate: raw.startDate, endDate: raw.endDate, isActive: raw.isActive };
      const validation = zodValidate(updateFinancialYearSchema, payload);
      if (!validation.success) {
        applyZodErrors(this.form, validation.fieldErrors);
        this.toast.error(Object.values(validation.fieldErrors)[0]?.[0] ?? 'Please correct the highlighted fields.');
        return;
      }
      applyZodErrors(this.form, undefined);

      this.saving.set(true);
      this.financialYearService.update(id, validation.data).subscribe({
        next: (res) => {
          this.saving.set(false);
          if (res.success) {
            this.toast.success(`${res.data.name} updated.`);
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
      return;
    }

    const validation = zodValidate(createFinancialYearSchema, raw);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.toast.error(Object.values(validation.fieldErrors)[0]?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    this.financialYearService.create(validation.data).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`${res.data.name} added.`);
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

  protected setCurrent(row: FinancialYear): void {
    this.financialYearService.setCurrent(row.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.toast.success(`${res.data.name} is now the current financial year.`);
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected toggleActive(row: FinancialYear): void {
    this.financialYearService.update(row.id, { isActive: !row.isActive }).subscribe({
      next: (res) => (res.success ? this.load() : this.toast.error(res.error.message)),
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected remove(row: FinancialYear): void {
    confirmDialog(this.dialog, {
      title: 'Delete financial year',
      message: `Delete ${row.name} (${row.description})? This is blocked if any document has already been numbered under it.`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.financialYearService.delete(row.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Deleted.');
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
