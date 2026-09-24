import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { ActivatedRoute } from '@angular/router';
import { createLookupSchema } from '@pon/shared';
import { Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { DataTableCellDirective } from '../../../shared/components/data-table/data-table-cell.directive';
import {
  DataTableComponent,
  type DataTableColumn,
  type DataTablePageEvent,
} from '../../../shared/components/data-table/data-table.component';
import type { LookupRow } from '../models/purchase.models';
import { LookupService } from '../services/purchase.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

/** Route `data` config that specialises this one component per master. */
export interface LookupConfig {
  type: string;
  title: string;
  subtitle: string;
  breadcrumbParent: string;
  /** Product categories only — enables the self-referencing parent selector. */
  hasParent?: boolean;
  /** Tax groups only — enables the rate field. */
  hasRate?: boolean;
}

/**
 * A single screen serving all six lookup masters (supplier category/type,
 * product category, brand, UOM, tax group). They differ only in labels and
 * two optional fields, so they share one component rather than six copies.
 * The variant comes from the route's `data.lookup` config.
 */
@Component({
  selector: 'app-lookup-master',
  imports: [ReactiveFormsModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    DataTableComponent,
    DataTableCellDirective,
    BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './lookup-master.component.html',
})
export class LookupMasterComponent {
  private readonly lookupService = inject(LookupService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly config = signal<LookupConfig>(this.route.snapshot.data['lookup'] as LookupConfig);

  protected readonly searchTerm = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);

  protected readonly loading = signal(false);
  protected readonly rows = signal<LookupRow[]>([]);
  protected readonly total = signal(0);

  /** Null when creating, the row id when editing. The panel is open whenever this is not `undefined`. */
  protected readonly editing = signal<string | null | undefined>(undefined);
  protected readonly saving = signal(false);

  /** Parent options exclude the row being edited, so it can't become its own parent. */
  protected readonly parentOptions = computed(() => {
    const currentId = this.editing();
    return this.rows().filter((row) => row.id !== currentId && !row.parentId);
  });

  protected readonly columns = computed<DataTableColumn[]>(() => {
    const cols: DataTableColumn[] = [
      { key: 'code', label: 'Code' },
      { key: 'name', label: 'Name' },
    ];
    if (this.config().hasParent) cols.push({ key: 'parentId', label: 'Parent' });
    if (this.config().hasRate) cols.push({ key: 'ratePercent', label: 'Rate %' });
    cols.push({ key: 'description', label: 'Description' }, { key: 'isActive', label: 'Active' }, { key: 'actions', label: '' });
    return cols;
  });

  protected readonly form: FormGroup = this.fb.group({
    code: ['', [Validators.required, Validators.maxLength(30)]],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    description: [''],
    parentId: [''],
    ratePercent: [0],
    isActive: [true],
  });

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.page.set(1);
      this.load();
    });
    this.load();
  }

  protected fieldError = fieldError;

  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  protected parentName(parentId: string | null): string {
    if (!parentId) return '—';
    return this.rows().find((row) => row.id === parentId)?.name ?? '—';
  }

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  protected onPageChange(event: DataTablePageEvent): void {
    this.page.set(event.page);
    this.pageSize.set(event.pageSize);
    this.load();
  }

  protected startCreate(): void {
    this.form.reset({ code: '', name: '', description: '', parentId: '', ratePercent: 0, isActive: true });
    applyZodErrors(this.form, undefined);
    this.editing.set(null);
  }

  protected startEdit(row: LookupRow, event?: Event): void {
    event?.stopPropagation();
    this.form.reset({
      code: row.code,
      name: row.name,
      description: row.description ?? '',
      parentId: row.parentId ?? '',
      ratePercent: row.ratePercent === null || row.ratePercent === undefined ? 0 : Number(row.ratePercent),
      isActive: row.isActive,
    });
    applyZodErrors(this.form, undefined);
    this.editing.set(row.id);
  }

  protected cancelEdit(): void {
    this.editing.set(undefined);
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      code: raw['code'],
      name: raw['name'],
      isActive: raw['isActive'],
    };
    if (raw['description']) payload['description'] = raw['description'];
    if (this.config().hasParent && raw['parentId']) payload['parentId'] = raw['parentId'];
    if (this.config().hasRate) payload['ratePercent'] = Number(raw['ratePercent']) || 0;

    const validation = zodValidate(createLookupSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    const editingId = this.editing();
    this.saving.set(true);
    const request = editingId
      ? this.lookupService.update(this.config().type, editingId, validation.data)
      : this.lookupService.create(this.config().type, validation.data);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(editingId ? `${this.config().title} updated.` : `${this.config().title} created.`);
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

  protected remove(row: LookupRow, event: Event): void {
    event.stopPropagation();
    confirmDialog(this.dialog, {
      title: `Delete ${this.config().title.toLowerCase()}`,
      message: `Delete "${row.name}" (${row.code})? Records already referencing it keep their link.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.lookupService.delete(this.config().type, row.id).subscribe({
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

  private load(): void {
    this.loading.set(true);
    this.lookupService
      .list(this.config().type, { search: this.searchTerm() || undefined, page: this.page(), pageSize: this.pageSize() })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.rows.set(res.data.items);
            this.total.set(res.data.total);
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }
}
