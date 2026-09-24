import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createWarehouseSchema, PICKING_STRATEGIES, PUTAWAY_STRATEGIES, WAREHOUSE_TYPES, type CreateWarehouseInput } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { WarehouseService } from '../services/purchase.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-warehouse-form',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './warehouse-form.component.html',
})
export class WarehouseFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly warehouseId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.warehouseId !== null && this.warehouseId !== 'new';
  protected readonly state = signal<LoadState>(this.isEdit ? 'loading' : 'ready');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly warehouseTypes = WAREHOUSE_TYPES;
  protected readonly putawayStrategies = PUTAWAY_STRATEGIES;
  protected readonly pickingStrategies = PICKING_STRATEGIES;

  protected readonly form: FormGroup = this.fb.group({
    code: ['', [Validators.required, Validators.maxLength(30)]],
    name: ['', [Validators.required, Validators.maxLength(150)]],
    addressLine1: [''],
    city: [''],
    state: [''],
    country: [''],
    postalCode: [''],
    contactPerson: [''],
    contactNumber: [''],
    capacity: [null as number | null],
    gstNumber: [''],
    warehouseType: ['FINISHED_GOODS'],
    binTrackingEnabled: [false],
    defaultPutawayStrategy: ['MANUAL'],
    defaultPickingStrategy: ['FIFO'],
    isActive: [true],
  });

  constructor() {
    if (this.isEdit) this.load();
  }

  protected fieldError = fieldError;

  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  private load(): void {
    this.warehouseService.get(this.warehouseId!).subscribe({
      next: (res) => {
        if (res.success) {
          const w = res.data;
          this.form.patchValue({ ...w, capacity: w.capacity === null ? null : Number(w.capacity) });
          this.state.set('ready');
        } else {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (value === '' || value === null) continue;
      payload[key] = value;
    }
    if (payload['capacity'] !== undefined) payload['capacity'] = Number(payload['capacity']);

    const validation = zodValidate(createWarehouseSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    const request = this.isEdit
      ? this.warehouseService.update(this.warehouseId!, validation.data)
      : this.warehouseService.create(validation.data as CreateWarehouseInput);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.isEdit ? 'Warehouse updated.' : 'Warehouse created.');
          void this.router.navigate(['/purchase/warehouses']);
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

  protected cancel(): void {
    void this.router.navigate(['/purchase/warehouses']);
  }
}
