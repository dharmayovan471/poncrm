import { Component, DestroyRef, Input, type OnChanges, type SimpleChanges, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { EMPLOYMENT_BEHAVIOURS, createLookupSchema } from '@pon/shared';
import { Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../../core/api/api-error.util';
import { ToastService } from '../../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../../core/validation/zod-form';
import { confirmDialog } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { DataTableCellDirective } from '../../../../shared/components/data-table/data-table-cell.directive';
import { DataTableComponent, type DataTableColumn, type DataTablePageEvent } from '../../../../shared/components/data-table/data-table.component';
import type { MasterRow } from '../models/setup-master.models';
import { MasterRegistryService } from '../services/master-registry.service';
import { AutoCapitalizeDirective } from '../../../../shared/directives/auto-capitalize.directive';

/**
 * One table + inline add/edit panel, driven entirely by `[type]` — the
 * generic UI for every "simple" registry master across all 10 setup
 * modules. Mirrors Purchase's `LookupMasterComponent` (same inline-panel
 * "Quick Add" pattern, same validation/delete flow) but is embeddable
 * inside a wizard step instead of owning its own route, and talks to the
 * unified `/api/masters/:type` endpoint instead of the Purchase-only one.
 */
@Component({
  selector: 'app-master-table',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatMenuModule, DataTableComponent, DataTableCellDirective, AutoCapitalizeDirective],
  templateUrl: './master-table.component.html',
})
export class MasterTableComponent implements OnChanges {
  private readonly registry = inject(MasterRegistryService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  @Input({ required: true }) type = '';
  @Input({ required: true }) title = '';
  @Input() hasParent = false;
  @Input() hasRate = false;
  @Input() hasBehaviour = false;

  protected readonly searchTerm = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(10);

  protected readonly loading = signal(false);
  protected readonly rows = signal<MasterRow[]>([]);
  protected readonly total = signal(0);

  /** Null when creating, the row id when editing. The panel is open whenever this is not `undefined`. */
  protected readonly editing = signal<string | null | undefined>(undefined);
  protected readonly saving = signal(false);

  protected readonly parentOptions = computed(() => {
    const currentId = this.editing();
    return this.rows().filter((row) => row.id !== currentId && !row.parentId);
  });

  protected readonly columns = computed<DataTableColumn[]>(() => {
    const cols: DataTableColumn[] = [
      { key: 'code', label: 'Code' },
      { key: 'name', label: 'Name' },
    ];
    if (this.hasParent) cols.push({ key: 'parentId', label: 'Parent' });
    if (this.hasRate) cols.push({ key: 'ratePercent', label: 'Rate %' });
    if (this.hasBehaviour) cols.push({ key: 'behaviour', label: 'Behaviour' });
    cols.push({ key: 'isActive', label: 'Status' }, { key: 'actions', label: '' });
    return cols;
  });

  /** Offered only for employment statuses; the label stays the tenant's to choose. */
  protected readonly behaviours = EMPLOYMENT_BEHAVIOURS;

  protected readonly form: FormGroup = this.fb.group({
    code: ['', [Validators.required, Validators.maxLength(30)]],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    description: [''],
    parentId: [''],
    ratePercent: [0],
    behaviour: ['ACTIVE'],
    isActive: [true],
  });

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.page.set(1);
      this.load();
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['type'] && this.type) {
      this.searchTerm.set('');
      this.page.set(1);
      this.editing.set(undefined);
      this.load();
    }
  }

  protected fieldError = fieldError;

  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  protected parentName(parentId: string | null | undefined): string {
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
    this.form.reset({ code: '', name: '', description: '', parentId: '', ratePercent: 0, behaviour: 'ACTIVE', isActive: true });
    applyZodErrors(this.form, undefined);
    this.editing.set(null);
  }

  protected startEdit(row: MasterRow, event?: Event): void {
    event?.stopPropagation();
    this.form.reset({
      code: row.code,
      name: row.name,
      description: row.description ?? '',
      parentId: row.parentId ?? '',
      ratePercent: row.ratePercent === null || row.ratePercent === undefined ? 0 : Number(row.ratePercent),
      behaviour: row.behaviour ?? 'ACTIVE',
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
    const payload: Record<string, unknown> = { code: raw['code'], name: raw['name'], isActive: raw['isActive'] };
    if (raw['description']) payload['description'] = raw['description'];
    if (this.hasParent && raw['parentId']) payload['parentId'] = raw['parentId'];
    if (this.hasRate) payload['ratePercent'] = Number(raw['ratePercent']) || 0;
    if (this.hasBehaviour) payload['behaviour'] = raw['behaviour'];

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
    const request = editingId ? this.registry.update(this.type, editingId, validation.data) : this.registry.create(this.type, validation.data);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(editingId ? `${this.title} updated.` : `${this.title} created.`);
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

  protected remove(row: MasterRow, event: Event): void {
    event.stopPropagation();
    confirmDialog(this.dialog, {
      title: `Delete ${this.title.toLowerCase()}`,
      message: `Delete "${row.name}" (${row.code})? Records already referencing it keep their link.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.registry.delete(this.type, row.id).subscribe({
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
    this.registry.list(this.type, { search: this.searchTerm() || undefined, page: this.page(), pageSize: this.pageSize() }).subscribe({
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
