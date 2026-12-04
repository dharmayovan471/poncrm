import { Component, computed, inject, signal } from '@angular/core';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import {
  ADJUSTMENT_REASONS,
  ADJUSTMENT_TYPES,
  createAdjustmentSchema,
  type AdjustmentStatus,
  type CreateAdjustmentInput,
} from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { promptDialog } from '../../../shared/components/prompt-dialog/prompt-dialog.component';
import type { AdjustmentItem } from '../models/stock-operations.models';
import type { Product, Warehouse } from '../../purchase/models/purchase.models';
import { ProductService, WarehouseService } from '../../purchase/services/purchase.service';
import { StockAdjustmentService } from '../services/stock-operations.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

/**
 * Create and drive a stock adjustment. An adjustment can create or destroy
 * inventory without a supplier document, so it never posts straight from
 * draft — it goes draft → submitted → approved → posted, and each step is a
 * separate right.
 */
@Component({
  selector: 'app-adjustment-form',
  imports: [UnitPipe, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './adjustment-form.component.html',
})
export class AdjustmentFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly adjustmentService = inject(StockAdjustmentService);
  private readonly productService = inject(ProductService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);

  protected readonly types = ADJUSTMENT_TYPES;
  protected readonly reasons = ADJUSTMENT_REASONS;

  protected readonly adjustmentId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.adjustmentId !== null && this.adjustmentId !== 'new';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly products = signal<Product[]>([]);
  protected readonly warehouses = signal<Warehouse[]>([]);
  protected readonly adjustmentNumber = signal('');
  protected readonly status = signal<AdjustmentStatus>('DRAFT');
  protected readonly savedItems = signal<AdjustmentItem[]>([]);
  protected readonly approvalComments = signal<string | null>(null);
  protected readonly totalValue = signal('0');

  /** Only a draft can be changed; everything after approval is a record. */
  protected readonly readOnly = computed(() => this.isEdit && this.status() !== 'DRAFT');
  protected readonly canSubmit = computed(() => this.isEdit && this.status() === 'DRAFT');
  protected readonly canDecide = computed(() => this.status() === 'PENDING_APPROVAL');
  protected readonly canPost = computed(() => this.status() === 'APPROVED');

  protected readonly form: FormGroup = this.fb.group({
    adjustmentDate: [new Date().toISOString().slice(0, 10), Validators.required],
    warehouseId: ['', Validators.required],
    adjustmentType: ['DECREASE', Validators.required],
    reason: ['PHYSICAL_COUNT', Validators.required],
    remarks: [''],
    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }

  constructor() {
    this.bootstrap();
  }

  protected fieldError = fieldError;

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  private bootstrap(): void {
    forkJoin({
      products: this.productService.list({ pageSize: 100, isActive: true }),
      warehouses: this.warehouseService.list({ pageSize: 100, isActive: true }),
    }).subscribe({
      next: ({ products, warehouses }) => {
        if (products.success) this.products.set(products.data.items);
        if (warehouses.success) this.warehouses.set(warehouses.data.items);
        if (this.isEdit) this.loadAdjustment();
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

  private loadAdjustment(): void {
    this.adjustmentService.get(this.adjustmentId!).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const adj = res.data;
        this.adjustmentNumber.set(adj.adjustmentNumber);
        this.status.set(adj.status);
        this.savedItems.set(adj.items);
        this.approvalComments.set(adj.approvalComments);
        this.totalValue.set(adj.totalValue);

        this.form.patchValue({
          adjustmentDate: adj.adjustmentDate,
          warehouseId: adj.warehouseId,
          adjustmentType: adj.adjustmentType,
          reason: adj.reason,
          remarks: adj.remarks ?? '',
        });

        this.items.clear();
        for (const item of adj.items) {
          this.items.push(
            this.fb.group({
              productId: [item.productId, Validators.required],
              physicalQuantity: [item.physicalQuantity === null ? null : Number(item.physicalQuantity)],
              adjustmentQuantity: [Number(item.adjustmentQuantity), Validators.required],
              remarks: [item.remarks ?? ''],
            }),
          );
        }

        if (this.readOnly()) this.form.disable();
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
        physicalQuantity: [null as number | null],
        adjustmentQuantity: [1, Validators.required],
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
      adjustmentDate: raw['adjustmentDate'],
      warehouseId: raw['warehouseId'],
      adjustmentType: raw['adjustmentType'],
      reason: raw['reason'],
      items: (raw['items'] as Record<string, unknown>[]).map((item) => {
        const line: Record<string, unknown> = {
          productId: item['productId'],
          adjustmentQuantity: Number(item['adjustmentQuantity']),
        };
        if (item['physicalQuantity'] !== null && item['physicalQuantity'] !== '') {
          line['physicalQuantity'] = Number(item['physicalQuantity']);
        }
        if (item['remarks']) line['remarks'] = item['remarks'];
        return line;
      }),
    };
    if (raw['remarks']) payload['remarks'] = raw['remarks'];

    const validation = zodValidate(createAdjustmentSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(validation.fieldErrors['items']?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    const request = this.isEdit
      ? this.adjustmentService.update(this.adjustmentId!, validation.data)
      : this.adjustmentService.create(validation.data as CreateAdjustmentInput);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.isEdit ? 'Adjustment updated.' : `Adjustment ${res.data.adjustmentNumber} created.`);
          void this.router.navigate(['/inventory/adjustments', res.data.id]);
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

  private runAction(action: 'submit' | 'post'): void {
    this.saving.set(true);
    const request =
      action === 'submit'
        ? this.adjustmentService.submit(this.adjustmentId!)
        : this.adjustmentService.post(this.adjustmentId!);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.status.set(res.data.status);
          this.savedItems.set(res.data.items);
          this.toast.success(action === 'submit' ? 'Submitted for approval.' : 'Posted — stock updated.');
          if (action === 'post') void this.router.navigate(['/inventory/stock']);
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

  protected submitForApproval(): void {
    this.runAction('submit');
  }

  protected post(): void {
    confirmDialog(this.dialog, {
      title: 'Post adjustment',
      message: 'Apply this adjustment to stock? It writes immutable ledger entries and cannot be undone — a correction would be a new adjustment.',
      confirmLabel: 'Post to stock',
      cancelLabel: 'Cancel',
    }).subscribe((confirmed) => {
      if (confirmed) this.runAction('post');
    });
  }

  protected decide(decision: 'APPROVED' | 'REJECTED'): void {
    promptDialog(this.dialog, {
      title: decision === 'APPROVED' ? 'Approve adjustment' : 'Reject adjustment',
      label: 'Comments',
      confirmLabel: decision === 'APPROVED' ? 'Approve' : 'Reject',
      required: decision === 'REJECTED',
    }).subscribe((comments) => {
      if (comments === null) return;
      this.saving.set(true);
      this.adjustmentService.decide(this.adjustmentId!, { decision, comments: comments || undefined }).subscribe({
        next: (res) => {
          this.saving.set(false);
          if (res.success) {
            this.status.set(res.data.status);
            this.approvalComments.set(res.data.approvalComments);
            this.toast.success(decision === 'APPROVED' ? 'Approved.' : 'Rejected.');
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
    void this.router.navigate(['/inventory/adjustments']);
  }
}
