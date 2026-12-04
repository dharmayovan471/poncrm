import { Component, inject, signal } from '@angular/core';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import { createTransferSchema, type CreateTransferInput } from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { Product, Warehouse } from '../../purchase/models/purchase.models';
import { ProductService, WarehouseService } from '../../purchase/services/purchase.service';
import { StockTransferService } from '../services/stock-operations.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-transfer-form',
  imports: [UnitPipe, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './transfer-form.component.html',
})
export class TransferFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly transferService = inject(StockTransferService);
  private readonly productService = inject(ProductService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly products = signal<Product[]>([]);
  protected readonly warehouses = signal<Warehouse[]>([]);

  protected readonly form: FormGroup = this.fb.group({
    transferDate: [new Date().toISOString().slice(0, 10), Validators.required],
    sourceWarehouseId: ['', Validators.required],
    destinationWarehouseId: ['', Validators.required],
    remarks: [''],
    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }

  constructor() {
    forkJoin({
      products: this.productService.list({ pageSize: 100, isActive: true }),
      warehouses: this.warehouseService.list({ pageSize: 100, isActive: true }),
    }).subscribe({
      next: ({ products, warehouses }) => {
        if (products.success) this.products.set(products.data.items);
        if (warehouses.success) this.warehouses.set(warehouses.data.items);
        this.addLine();
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected fieldError = fieldError;

  /** Prevents choosing the same warehouse at both ends, which the server rejects anyway. */
  protected destinationOptions(): Warehouse[] {
    const source = this.form.get('sourceWarehouseId')?.value as string;
    return this.warehouses().filter((w) => w.id !== source);
  }

  protected onSourceChanged(): void {
    if (this.form.get('destinationWarehouseId')?.value === this.form.get('sourceWarehouseId')?.value) {
      this.form.patchValue({ destinationWarehouseId: '' });
    }
  }

  protected addLine(): void {
    this.items.push(
      this.fb.group({
        productId: ['', Validators.required],
        quantity: [1, Validators.required],
        remarks: [''],
      }),
    );
  }

  protected removeLine(index: number): void {
    this.items.removeAt(index);
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      transferDate: raw['transferDate'],
      sourceWarehouseId: raw['sourceWarehouseId'],
      destinationWarehouseId: raw['destinationWarehouseId'],
      items: (raw['items'] as Record<string, unknown>[]).map((item) => {
        const line: Record<string, unknown> = {
          productId: item['productId'],
          quantity: Number(item['quantity']),
        };
        if (item['remarks']) line['remarks'] = item['remarks'];
        return line;
      }),
    };
    if (raw['remarks']) payload['remarks'] = raw['remarks'];

    const validation = zodValidate(createTransferSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(
        validation.fieldErrors['destinationWarehouseId']?.[0] ?? validation.fieldErrors['items']?.[0] ?? 'Please correct the highlighted fields.',
      );
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    this.transferService.create(validation.data as CreateTransferInput).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`${res.data.transferNumber} created.`);
          void this.router.navigate(['/inventory/transfers', res.data.id]);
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
    void this.router.navigate(['/inventory/transfers']);
  }
}
