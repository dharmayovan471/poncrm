import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import { createStockCountSchema, type CreateStockCountInput } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { Warehouse } from '../../purchase/models/purchase.models';
import { WarehouseService } from '../../purchase/services/purchase.service';
import type { BinListRow, ZoneListRow } from '../models/location.models';
import { LocationService } from '../services/location.service';
import { StockCountService } from '../services/stock-count.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-stock-count-new',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './stock-count-new.component.html',
})
export class StockCountNewComponent {
  private readonly fb = inject(FormBuilder);
  private readonly countService = inject(StockCountService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly locationService = inject(LocationService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly warehouses = signal<Warehouse[]>([]);
  protected readonly zones = signal<ZoneListRow[]>([]);
  protected readonly bins = signal<BinListRow[]>([]);

  protected readonly form: FormGroup = this.fb.group({
    countDate: [new Date().toISOString().slice(0, 10), Validators.required],
    warehouseId: ['', Validators.required],
    zoneId: [''],
    binId: [''],
    blindCount: [true],
    remarks: [''],
  });

  constructor() {
    this.warehouseService.list({ pageSize: 100, isActive: true }).subscribe({
      next: (res) => {
        if (res.success) {
          this.warehouses.set(res.data.items);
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

  protected readonly fieldError = fieldError;

  protected cancel(): void {
    void this.router.navigate(['/inventory/stock-counts']);
  }

  /** A warehouse change invalidates whatever zone/bin scope was picked for the previous one. */
  protected onWarehouseChanged(): void {
    this.form.patchValue({ zoneId: '', binId: '' });
    this.bins.set([]);
    const warehouseId = this.form.get('warehouseId')?.value as string;
    if (!warehouseId) {
      this.zones.set([]);
      return;
    }
    this.locationService.listZones({ warehouseId, pageSize: 100, isActive: true }).subscribe({
      next: (res) => {
        if (res.success) this.zones.set(res.data.items);
      },
    });
  }

  /** A zone change narrows the bin picker to that zone; clearing it falls back to the whole warehouse's bins. */
  protected onZoneChanged(): void {
    this.form.patchValue({ binId: '' });
    const warehouseId = this.form.get('warehouseId')?.value as string;
    const zoneId = this.form.get('zoneId')?.value as string;
    if (!warehouseId) {
      this.bins.set([]);
      return;
    }
    this.locationService.listBins({ warehouseId, zoneId: zoneId || undefined, pageSize: 200, sortBy: 'code', sortDir: 'asc' }).subscribe({
      next: (res) => {
        if (res.success) this.bins.set(res.data.items);
      },
    });
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: CreateStockCountInput = {
      countDate: raw['countDate'] as string,
      warehouseId: raw['warehouseId'] as string,
      zoneId: (raw['zoneId'] as string) || undefined,
      binId: (raw['binId'] as string) || undefined,
      blindCount: raw['blindCount'] as boolean,
      remarks: (raw['remarks'] as string) || undefined,
    };

    const validation = zodValidate(createStockCountSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.toast.error(validation.fieldErrors['warehouseId']?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }

    this.saving.set(true);
    this.countService.create(validation.data).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`Count sheet ${res.data.countNumber} opened — system quantities frozen.`);
          void this.router.navigate(['/inventory/stock-counts', res.data.id]);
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
}
