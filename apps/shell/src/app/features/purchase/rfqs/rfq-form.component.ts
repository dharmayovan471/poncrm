import { Component, computed, inject, signal } from '@angular/core';
import { UomSelectComponent } from '../../../shared/units/uom-select.component';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createRfqSchema, type CreateRfqInput } from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { SourceableRequisition } from '../models/procurement.models';
import type { Product, Supplier } from '../models/purchase.models';
import { RequisitionService, RfqService } from '../services/procurement.service';
import { ProductService, SupplierService } from '../services/purchase.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-rfq-form',
  imports: [UomSelectComponent, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './rfq-form.component.html',
})
export class RfqFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly rfqService = inject(RfqService);
  private readonly requisitionService = inject(RequisitionService);
  private readonly productService = inject(ProductService);
  private readonly supplierService = inject(SupplierService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly products = signal<Product[]>([]);
  protected readonly suppliers = signal<Supplier[]>([]);
  protected readonly sourceableRequisitions = signal<SourceableRequisition[]>([]);

  /** Suppliers ticked to receive this RFQ. */
  protected readonly selectedSupplierIds = signal<Set<string>>(new Set());
  protected readonly selectedSupplierCount = computed(() => this.selectedSupplierIds().size);

  protected readonly form: FormGroup = this.fb.group({
    rfqDate: [new Date().toISOString().slice(0, 10), Validators.required],
    purchaseRequisitionId: [''],
    requiredDate: [''],
    currency: ['INR'],
    terms: [''],
    remarks: [''],
    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }

  constructor() {
    this.bootstrap(this.route.snapshot.queryParamMap.get('requisitionId'));
  }

  protected fieldError = fieldError;

  protected isSupplierSelected(supplierId: string): boolean {
    return this.selectedSupplierIds().has(supplierId);
  }

  protected toggleSupplier(supplierId: string): void {
    const next = new Set(this.selectedSupplierIds());
    if (next.has(supplierId)) next.delete(supplierId);
    else next.add(supplierId);
    this.selectedSupplierIds.set(next);
  }

  private bootstrap(preselectedRequisitionId: string | null): void {
    forkJoin({
      products: this.productService.list({ pageSize: 100, isActive: true }),
      suppliers: this.supplierService.list({ pageSize: 100, status: 'ACTIVE' }),
      requisitions: this.requisitionService.sourceable(),
    }).subscribe({
      next: ({ products, suppliers, requisitions }) => {
        if (products.success) this.products.set(products.data.items);
        if (suppliers.success) this.suppliers.set(suppliers.data.items);
        if (requisitions.success) this.sourceableRequisitions.set(requisitions.data);

        if (preselectedRequisitionId) {
          this.form.patchValue({ purchaseRequisitionId: preselectedRequisitionId });
          this.loadRequisitionLines(preselectedRequisitionId);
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

  /** Pre-loads the RFQ's lines from the requisition being sourced. */
  protected onRequisitionSelected(requisitionId: string): void {
    if (!requisitionId) {
      this.items.clear();
      this.addLine();
      return;
    }
    this.loadRequisitionLines(requisitionId);
  }

  private loadRequisitionLines(requisitionId: string): void {
    this.requisitionService.linesForRfq(requisitionId).subscribe({
      next: (res) => {
        if (res.success) {
          this.items.clear();
          for (const line of res.data) {
            this.items.push(
              this.fb.group({
                productId: [line.productId, Validators.required],
              uomId: [(line as { uomId?: string | null }).uomId ?? ''],
                description: [line.description ?? ''],
                requestedQuantity: [Number(line.requestedQuantity), Validators.required],
              }),
            );
          }
          if (this.items.length === 0) this.addLine();
        }
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.toast.error(extractApiError(err).message);
        if (this.items.length === 0) this.addLine();
        this.state.set('ready');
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
      }),
    );
  }

  protected removeLine(index: number): void {
    this.items.removeAt(index);
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      rfqDate: raw['rfqDate'],
      currency: raw['currency'] || 'INR',
      supplierIds: [...this.selectedSupplierIds()],
      items: (raw['items'] as Record<string, unknown>[]).map((item) => ({
        productId: item['productId'],
        uomId: (item['uomId'] as string) || undefined,
        description: item['description'] || undefined,
        requestedQuantity: Number(item['requestedQuantity']),
      })),
    };
    for (const key of ['purchaseRequisitionId', 'requiredDate', 'terms', 'remarks']) {
      if (raw[key]) payload[key] = raw[key];
    }

    const validation = zodValidate(createRfqSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(
        validation.fieldErrors['supplierIds']?.[0] ?? validation.fieldErrors['items']?.[0] ?? 'Please correct the highlighted fields.',
      );
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    this.rfqService.create(validation.data as CreateRfqInput).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`${res.data.rfqNumber} created.`);
          void this.router.navigate(['/purchase/rfqs', res.data.id]);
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
    void this.router.navigate(['/purchase/rfqs']);
  }
}