import { Component, computed, inject, signal } from '@angular/core';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createOpeningStockSchema, type AdjustmentStatus, type CreateOpeningStockInput } from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { Product, Warehouse } from '../../purchase/models/purchase.models';
import { ProductService, WarehouseService } from '../../purchase/services/purchase.service';
import { OpeningStockService } from '../services/stock-operations.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

const round = (value: number) => Math.round(value * 100) / 100;

@Component({
  selector: 'app-opening-stock-form',
  imports: [UnitPipe, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './opening-stock-form.component.html',
})
export class OpeningStockFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly openingStockService = inject(OpeningStockService);
  private readonly productService = inject(ProductService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);

  protected readonly openingId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.openingId !== null && this.openingId !== 'new';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly products = signal<Product[]>([]);
  protected readonly warehouses = signal<Warehouse[]>([]);
  protected readonly openingNumber = signal('');
  protected readonly status = signal<AdjustmentStatus>('DRAFT');

  private readonly linesVersion = signal(0);

  protected readonly readOnly = computed(() => this.isEdit && this.status() !== 'DRAFT');
  protected readonly canPost = computed(() => this.isEdit && this.status() === 'DRAFT');

  protected readonly total = computed(() => {
    this.linesVersion();
    return round(
      this.items.controls.reduce((sum, control) => {
        const v = control.value as Record<string, unknown>;
        return sum + round((Number(v['quantity']) || 0) * (Number(v['unitCost']) || 0));
      }, 0),
    );
  });

  protected readonly form: FormGroup = this.fb.group({
    openingDate: [new Date().toISOString().slice(0, 10), Validators.required],
    financialYear: [''],
    warehouseId: ['', Validators.required],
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
        if (this.isEdit) this.load();
        else {
          this.addLine();
          this.state.set('ready');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected fieldError = fieldError;

  protected onLineChanged(): void {
    this.linesVersion.update((v) => v + 1);
  }

  protected lineValue(index: number): number {
    this.linesVersion();
    const v = this.items.at(index).value as Record<string, unknown>;
    return round((Number(v['quantity']) || 0) * (Number(v['unitCost']) || 0));
  }

  private load(): void {
    this.openingStockService.get(this.openingId!).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const opening = res.data;
        this.openingNumber.set(opening.openingNumber);
        this.status.set(opening.status);
        this.form.patchValue({
          openingDate: opening.openingDate,
          financialYear: opening.financialYear ?? '',
          warehouseId: opening.warehouseId,
          remarks: opening.remarks ?? '',
        });

        this.items.clear();
        for (const item of opening.items) {
          this.items.push(
            this.fb.group({
              productId: [item.productId, Validators.required],
              quantity: [Number(item.quantity), Validators.required],
              unitCost: [Number(item.unitCost), Validators.required],
            }),
          );
        }

        if (this.readOnly()) this.form.disable();
        this.onLineChanged();
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected addLine(): void {
    this.items.push(
      this.fb.group({
        productId: ['', Validators.required],
        quantity: [1, Validators.required],
        unitCost: [0, Validators.required],
      }),
    );
    this.onLineChanged();
  }

  protected removeLine(index: number): void {
    this.items.removeAt(index);
    this.onLineChanged();
  }

  /** Seeds cost from the product's standard purchase price. */
  protected onProductSelected(index: number, productId: string): void {
    const product = this.products().find((p) => p.id === productId);
    if (!product) return;
    const line = this.items.at(index);
    if (Number(line.get('unitCost')?.value) === 0) {
      line.patchValue({ unitCost: Number(product.standardPurchasePrice) });
    }
    this.onLineChanged();
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      openingDate: raw['openingDate'],
      warehouseId: raw['warehouseId'],
      items: (raw['items'] as Record<string, unknown>[]).map((item) => ({
        productId: item['productId'],
        quantity: Number(item['quantity']),
        unitCost: Number(item['unitCost']),
      })),
    };
    for (const key of ['financialYear', 'remarks']) {
      if (raw[key]) payload[key] = raw[key];
    }

    const validation = zodValidate(createOpeningStockSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(validation.fieldErrors['items']?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    const request = this.isEdit
      ? this.openingStockService.update(this.openingId!, validation.data)
      : this.openingStockService.create(validation.data as CreateOpeningStockInput);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.isEdit ? 'Opening stock updated.' : `${res.data.openingNumber} created.`);
          void this.router.navigate(['/inventory/opening-stock', res.data.id]);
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

  protected post(): void {
    confirmDialog(this.dialog, {
      title: 'Post opening stock',
      message: 'Post these balances to stock? Ledger entries are written and cannot be undone — a correction would be a stock adjustment.',
      confirmLabel: 'Post to stock',
      cancelLabel: 'Cancel',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.saving.set(true);
      this.openingStockService.post(this.openingId!).subscribe({
        next: (res) => {
          this.saving.set(false);
          if (res.success) {
            this.status.set(res.data.status);
            this.form.disable();
            this.toast.success('Opening stock posted.');
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  protected cancel(): void {
    void this.router.navigate(['/inventory/opening-stock']);
  }
}
