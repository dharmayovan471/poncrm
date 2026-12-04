import { Component, computed, inject, signal } from '@angular/core';
import { UomSelectComponent } from '../../../shared/units/uom-select.component';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import {
  REQUISITION_EDITABLE_STATUSES,
  REQUISITION_PRIORITIES,
  createRequisitionSchema,
  type CreateRequisitionInput,
  type RequisitionStatus,
} from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { Product, Warehouse } from '../models/purchase.models';
import { RequisitionService } from '../services/procurement.service';
import { ProductService, WarehouseService } from '../services/purchase.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

const round = (value: number) => Math.round(value * 100) / 100;

@Component({
  selector: 'app-requisition-form',
  imports: [UomSelectComponent, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './requisition-form.component.html',
})
export class RequisitionFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly requisitionService = inject(RequisitionService);
  private readonly productService = inject(ProductService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly priorities = REQUISITION_PRIORITIES;

  protected readonly requisitionId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.requisitionId !== null && this.requisitionId !== 'new';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly products = signal<Product[]>([]);
  protected readonly warehouses = signal<Warehouse[]>([]);

  protected readonly prNumber = signal('');
  protected readonly status = signal<RequisitionStatus>('DRAFT');
  protected readonly approvalComments = signal<string | null>(null);

  /** A requisition locks once approval has run. */
  protected readonly readOnly = computed(
    () => this.isEdit && !(REQUISITION_EDITABLE_STATUSES as readonly string[]).includes(this.status()),
  );

  private readonly linesVersion = signal(0);

  protected readonly form: FormGroup = this.fb.group({
    prDate: [new Date().toISOString().slice(0, 10), Validators.required],
    warehouseId: [''],
    requiredDate: [''],
    priority: ['NORMAL'],
    remarks: [''],
    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }

  /** Indicative total; the server derives the stored value the same way. */
  protected readonly estimatedTotal = computed(() => {
    this.linesVersion();
    return round(
      this.items.controls.reduce((sum, control) => {
        const v = control.value as Record<string, unknown>;
        return sum + round((Number(v['requestedQuantity']) || 0) * (Number(v['estimatedRate']) || 0));
      }, 0),
    );
  });

  constructor() {
    this.bootstrap();
  }

  protected fieldError = fieldError;

  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  protected onLineChanged(): void {
    this.linesVersion.update((v) => v + 1);
  }

  protected lineAmount(index: number): number {
    this.linesVersion();
    const v = this.items.at(index).value as Record<string, unknown>;
    return round((Number(v['requestedQuantity']) || 0) * (Number(v['estimatedRate']) || 0));
  }

  private bootstrap(): void {
    forkJoin({
      products: this.productService.list({ pageSize: 100, isActive: true }),
      warehouses: this.warehouseService.list({ pageSize: 100, isActive: true }),
    }).subscribe({
      next: ({ products, warehouses }) => {
        if (products.success) this.products.set(products.data.items);
        if (warehouses.success) this.warehouses.set(warehouses.data.items);

        if (this.isEdit) {
          this.loadRequisition();
        } else {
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

  private loadRequisition(): void {
    this.requisitionService.get(this.requisitionId!).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const pr = res.data;
        this.prNumber.set(pr.prNumber);
        this.status.set(pr.status);
        this.approvalComments.set(pr.approvalComments ?? pr.rejectedReason);

        this.form.patchValue({
          prDate: pr.prDate,
          warehouseId: pr.warehouseId ?? '',
          requiredDate: pr.requiredDate ?? '',
          priority: pr.priority,
          remarks: pr.remarks ?? '',
        });

        this.items.clear();
        for (const item of pr.items) {
          this.items.push(
            this.fb.group({
              productId: [item.productId, Validators.required],
              uomId: [(item as { uomId?: string | null }).uomId ?? ''],
              description: [item.description ?? ''],
              requestedQuantity: [Number(item.requestedQuantity), Validators.required],
              estimatedRate: [Number(item.estimatedRate)],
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
        uomId: [''],
        description: [''],
        requestedQuantity: [1, Validators.required],
        estimatedRate: [0],
      }),
    );
    this.onLineChanged();
  }

  protected removeLine(index: number): void {
    this.items.removeAt(index);
    this.onLineChanged();
  }

  /** Seeds the estimate from the product's standard purchase price. */
  protected onProductSelected(index: number, productId: string): void {
    const product = this.products().find((p) => p.id === productId);
    if (!product) return;
    const line = this.items.at(index);
    if (Number(line.get('estimatedRate')?.value) === 0) {
      line.patchValue({ estimatedRate: Number(product.standardPurchasePrice) });
    }
    this.onLineChanged();
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      prDate: raw['prDate'],
      priority: raw['priority'],
      items: (raw['items'] as Record<string, unknown>[]).map((item) => ({
        productId: item['productId'],
        uomId: (item['uomId'] as string) || undefined,
        description: item['description'] || undefined,
        requestedQuantity: Number(item['requestedQuantity']),
        estimatedRate: Number(item['estimatedRate']) || 0,
      })),
    };
    for (const key of ['warehouseId', 'requiredDate', 'remarks']) {
      if (raw[key]) payload[key] = raw[key];
    }

    const validation = zodValidate(createRequisitionSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(validation.fieldErrors['items']?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    const request = this.isEdit
      ? this.requisitionService.update(this.requisitionId!, validation.data)
      : this.requisitionService.create(validation.data as CreateRequisitionInput);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.isEdit ? 'Requisition updated.' : `Requisition ${res.data.prNumber} created.`);
          void this.router.navigate(['/purchase/requisitions']);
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

  protected submitForApproval(): void {
    this.saving.set(true);
    this.requisitionService.submit(this.requisitionId!).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success('Submitted for approval.');
          void this.router.navigate(['/purchase/requisitions']);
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

  protected raiseRfq(): void {
    void this.router.navigate(['/purchase/rfqs', 'new'], { queryParams: { requisitionId: this.requisitionId } });
  }

  protected cancel(): void {
    void this.router.navigate(['/purchase/requisitions']);
  }
}