import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute } from '@angular/router';
import { LEAD_BEHAVIOURS, createCrmMasterSchema, type CrmMasterType } from '@pon/shared';
import { Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { CrmMasterRow } from '../models/crm-master.models';
import { CrmMasterService } from '../services/crm-master.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

/** Route `data` config that specialises this one component per master. */
export interface CrmMasterConfig {
  type: CrmMasterType;
  title: string;
  subtitle: string;
  /** Status and stage: the behaviour the engine reads, plus a default row. */
  hasBehaviour?: boolean;
  /** Stage only: weighted-pipeline probability. */
  hasProbability?: boolean;
  /** Status, stage, temperature: badge colour. */
  hasColour?: boolean;
  /** Territory only. */
  hasRegion?: boolean;
  /** Sales team only. */
  hasTerritory?: boolean;
  /** Stages and statuses are ordered lists the user can rearrange. */
  orderable?: boolean;
}

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-crm-master',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './crm-master.component.html',
})
export class CrmMasterComponent {
  private readonly masterService = inject(CrmMasterService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly config = signal<CrmMasterConfig>(this.route.snapshot.data['master'] as CrmMasterConfig);
  protected readonly behaviours = LEAD_BEHAVIOURS;

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly searchTerm = signal('');
  protected readonly rows = signal<CrmMasterRow[]>([]);
  protected readonly total = signal(0);

  /** Null when creating, the row id when editing; undefined means the panel is closed. */
  protected readonly editing = signal<string | null | undefined>(undefined);
  protected readonly saving = signal(false);

  /** Territory options for the sales-team form. */
  protected readonly territories = signal<CrmMasterRow[]>([]);

  protected readonly form: FormGroup = this.fb.group({
    code: ['', [Validators.required, Validators.maxLength(30)]],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    description: [''],
    sortOrder: [0],
    behaviour: ['OPEN'],
    probabilityPercent: [0],
    colour: [''],
    isDefault: [false],
    region: [''],
    territoryId: [''],
    isActive: [true],
  });

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.load();
    });
    this.load();
    if (this.config().hasTerritory) this.loadTerritories();
  }

  protected fieldError = fieldError;

  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  protected label(value: string | undefined): string {
    return (value ?? '').replace(/_/g, ' ');
  }

  /** A behaviour that ends the lead's life reads differently from an open one. */
  protected behaviourClass(behaviour: string | undefined): string {
    return (
      {
        OPEN: 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
        QUALIFIED: 'bg-purple-50 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
        CONVERTED: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
        LOST: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
        UNQUALIFIED: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
      }[behaviour ?? ''] ?? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
    );
  }

  protected territoryName(id: string | null | undefined): string {
    if (!id) return '—';
    return this.territories().find((t) => t.id === id)?.name ?? '—';
  }

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  private loadTerritories(): void {
    this.masterService.list('territories', { pageSize: 200, isActive: true }).subscribe({
      next: (res) => {
        if (res.success) this.territories.set(res.data.items);
      },
      error: () => undefined,
    });
  }

  protected load(): void {
    this.state.set('loading');
    this.masterService
      .list(this.config().type, { search: this.searchTerm() || undefined, pageSize: 200, sortBy: 'sortOrder', sortDir: 'asc' })
      .subscribe({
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
    const nextOrder = (this.rows().at(-1)?.sortOrder ?? 0) + 10;
    this.form.reset({
      code: '', name: '', description: '', sortOrder: nextOrder,
      behaviour: 'OPEN', probabilityPercent: 0, colour: '', isDefault: false,
      region: '', territoryId: '', isActive: true,
    });
    applyZodErrors(this.form, undefined);
    this.editing.set(null);
  }

  protected startEdit(row: CrmMasterRow): void {
    this.form.reset({
      code: row.code,
      name: row.name,
      description: row.description ?? '',
      sortOrder: row.sortOrder,
      behaviour: row.behaviour ?? 'OPEN',
      probabilityPercent: row.probabilityPercent === null || row.probabilityPercent === undefined ? 0 : Number(row.probabilityPercent),
      colour: row.colour ?? '',
      isDefault: row.isDefault ?? false,
      region: row.region ?? '',
      territoryId: row.territoryId ?? '',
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
    const cfg = this.config();

    // Send only what this master actually carries; the backend drops the rest
    // anyway, but an empty string would fail the colour pattern.
    const payload: Record<string, unknown> = {
      code: raw['code'],
      name: raw['name'],
      sortOrder: Number(raw['sortOrder']) || 0,
      isActive: raw['isActive'],
    };
    if (raw['description']) payload['description'] = raw['description'];
    if (cfg.hasBehaviour) {
      payload['behaviour'] = raw['behaviour'];
      payload['isDefault'] = raw['isDefault'];
    }
    if (cfg.hasProbability) payload['probabilityPercent'] = Number(raw['probabilityPercent']) || 0;
    if (cfg.hasColour && raw['colour']) payload['colour'] = raw['colour'];
    if (cfg.hasRegion && raw['region']) payload['region'] = raw['region'];
    if (cfg.hasTerritory && raw['territoryId']) payload['territoryId'] = raw['territoryId'];

    const validation = zodValidate(createCrmMasterSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(Object.values(validation.fieldErrors)[0]?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    const id = this.editing();
    this.saving.set(true);
    const request = id
      ? this.masterService.update(cfg.type, id, validation.data)
      : this.masterService.create(cfg.type, validation.data);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(id ? `${res.data.name} updated.` : `${res.data.name} added.`);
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

  protected toggleActive(row: CrmMasterRow): void {
    this.masterService.update(this.config().type, row.id, { isActive: !row.isActive }).subscribe({
      next: (res) => (res.success ? this.load() : this.toast.error(res.error.message)),
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected makeDefault(row: CrmMasterRow): void {
    this.masterService.update(this.config().type, row.id, { isDefault: true }).subscribe({
      next: (res) => {
        if (res.success) {
          this.toast.success(`${row.name} is now the default.`);
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  /** Swaps a row with its neighbour and persists the whole ordering. */
  protected move(row: CrmMasterRow, direction: -1 | 1): void {
    const current = [...this.rows()];
    const index = current.findIndex((r) => r.id === row.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= current.length) return;

    [current[index], current[target]] = [current[target]!, current[index]!];
    const items = current.map((r, i) => ({ id: r.id, sortOrder: (i + 1) * 10 }));

    // Show the new order immediately; the reload confirms it.
    this.rows.set(current.map((r, i) => ({ ...r, sortOrder: (i + 1) * 10 })));

    this.masterService.reorder(this.config().type, { items }).subscribe({
      next: (res) => {
        if (!res.success) {
          this.toast.error(res.error.message);
          this.load();
        }
      },
      error: (err: unknown) => {
        this.toast.error(extractApiError(err).message);
        this.load();
      },
    });
  }

  protected remove(row: CrmMasterRow): void {
    confirmDialog(this.dialog, {
      title: `Delete ${this.config().title.replace(/s$/, '').toLowerCase()}`,
      message: `Delete ${row.code} — ${row.name}? Records already using it keep their reference.`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.masterService.delete(this.config().type, row.id).subscribe({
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
