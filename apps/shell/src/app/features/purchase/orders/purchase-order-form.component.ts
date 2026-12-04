import { Component, computed, inject, signal } from '@angular/core';
import { UomSelectComponent } from '../../../shared/units/uom-select.component';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import {
  PAYMENT_TERMS,
  amendPurchaseOrderSchema,
  createPurchaseOrderSchema,
  type CreatePurchaseOrderInput,
} from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { Product, Supplier, Warehouse } from '../models/purchase.models';
import { ProductService, PurchaseOrderService, SupplierService, WarehouseService } from '../services/purchase.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

interface LineTotals {
  gross: number;
  discountAmount: number;
  taxable: number;
  taxAmount: number;
  freight: number;
  lineTotal: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

@Component({
  selector: 'app-purchase-order-form',
  imports: [UomSelectComponent, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './purchase-order-form.component.html',
})
export class PurchaseOrderFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly poService = inject(PurchaseOrderService);
  private readonly supplierService = inject(SupplierService);
  private readonly productService = inject(ProductService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly paymentTermOptions = PAYMENT_TERMS;

  protected readonly orderId = this.route.snapshot.paramMap.get('id');
  /**
   * Three modes share this form. Amending differs from editing in that the
   * order is already committed to a supplier: a reason is required, the
   * supplier is fixed, and saving sends the order back for re-approval.
   */
  protected readonly isAmend = this.route.snapshot.url.at(-1)?.path === 'amend';
  protected readonly isEdit = this.orderId !== null && this.orderId !== 'new' && !this.isAmend;
  private readonly isExisting = this.isEdit || this.isAmend;
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly suppliers = signal<Supplier[]>([]);
  protected readonly products = signal<Product[]>([]);
  protected readonly warehouses = signal<Warehouse[]>([]);

  /** Bumped on every line edit so the totals preview recomputes. */
  private readonly linesVersion = signal(0);

  protected readonly form: FormGroup = this.fb.group({
    supplierId: ['', Validators.required],
    poDate: [new Date().toISOString().slice(0, 10), Validators.required],
    warehouseId: ['', Validators.required],
    supplierContact: [''],
    billingAddress: [''],
    shippingAddress: [''],
    currency: ['INR'],
    paymentTerms: [''],
    deliveryTerms: [''],
    expectedDeliveryDate: [''],
    otherCharges: [0],
    remarks: [''],
    amendReason: [''],
    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }

  /**
   * A LOCAL PREVIEW ONLY. The server recomputes all of this in
   * recalculatePurchaseOrderTotals() and its result is what gets stored —
   * this exists so the buyer sees numbers while typing, and the form always
   * re-reads the saved order afterwards.
   */
  protected readonly totals = computed(() => {
    this.linesVersion();
    const lines: LineTotals[] = this.items.controls.map((control) => {
      const v = control.value as Record<string, unknown>;
      const quantity = Number(v['quantity']) || 0;
      const unitRate = Number(v['unitRate']) || 0;
      const discountPercent = Number(v['discountPercent']) || 0;
      const taxPercent = Number(v['taxPercent']) || 0;
      const freight = Number(v['freight']) || 0;

      const gross = round(quantity * unitRate);
      const discountAmount = round((gross * discountPercent) / 100);
      const taxable = round(gross - discountAmount);
      const taxAmount = round((taxable * taxPercent) / 100);
      return { gross, discountAmount, taxable, taxAmount, freight, lineTotal: round(taxable + taxAmount + freight) };
    });

    const sum = (pick: (l: LineTotals) => number) => round(lines.reduce((acc, l) => acc + pick(l), 0));
    const taxableAmount = sum((l) => l.taxable);
    const taxAmount = sum((l) => l.taxAmount);
    const freightAmount = sum((l) => l.freight);
    const otherCharges = round(Number(this.form.get('otherCharges')?.value) || 0);
    const beforeRounding = round(taxableAmount + taxAmount + freightAmount + otherCharges);
    const grandTotal = Math.round(beforeRounding);

    return {
      lines,
      grossAmount: sum((l) => l.gross),
      discountAmount: sum((l) => l.discountAmount),
      taxableAmount,
      taxAmount,
      freightAmount,
      otherCharges,
      roundOff: round(grandTotal - beforeRounding),
      grandTotal,
    };
  });

  constructor() {
    this.loadReferenceData();
  }

  protected fieldError = fieldError;

  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  protected onLineChanged(): void {
    this.linesVersion.update((v) => v + 1);
  }

  private loadReferenceData(): void {
    forkJoin({
      suppliers: this.supplierService.list({ pageSize: 100, status: 'ACTIVE' }),
      products: this.productService.list({ pageSize: 100, isActive: true }),
      warehouses: this.warehouseService.list({ pageSize: 100, isActive: true }),
    }).subscribe({
      next: ({ suppliers, products, warehouses }) => {
        if (suppliers.success) this.suppliers.set(suppliers.data.items);
        if (products.success) this.products.set(products.data.items);
        if (warehouses.success) this.warehouses.set(warehouses.data.items);

        if (this.isExisting) {
          this.loadOrder();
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

  private loadOrder(): void {
    this.poService.get(this.orderId!).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const po = res.data;
        this.form.patchValue({
          supplierId: po.supplierId,
          poDate: po.poDate,
          warehouseId: po.warehouseId,
          supplierContact: po.supplierContact ?? '',
          billingAddress: po.billingAddress ?? '',
          shippingAddress: po.shippingAddress ?? '',
          currency: po.currency,
          paymentTerms: po.paymentTerms ?? '',
          deliveryTerms: po.deliveryTerms ?? '',
          expectedDeliveryDate: po.expectedDeliveryDate ?? '',
          otherCharges: Number(po.otherCharges),
          remarks: po.remarks ?? '',
        });
        this.items.clear();
        for (const item of po.items) {
          this.items.push(
            this.fb.group({
              productId: [item.productId, Validators.required],
              uomId: [(item as { uomId?: string | null }).uomId ?? ''],
              description: [item.description ?? ''],
              quantity: [Number(item.quantity), Validators.required],
              unitRate: [Number(item.unitRate), Validators.required],
              discountPercent: [Number(item.discountPercent)],
              taxPercent: [Number(item.taxPercent)],
              freight: [Number(item.freight)],
            }),
          );
        }
        // The received quantity is the floor an amendment cannot go under, so
        // the form shows it against each line rather than letting the server
        // be the first thing to say no.
        this.receivedByLine.set(po.items.map((item) => Number(item.receivedQuantity)));
        this.poNumber.set(po.poNumber);
        this.amendmentNumber.set(po.amendmentNumber);

        if (this.isAmend) {
          // Disabled through the control rather than the DOM attribute, so
          // Angular owns the state and the disabled styling actually applies.
          // getRawValue() still reports the value; the amend payload drops it.
          this.form.get('supplierId')?.disable();
          this.form.get('currency')?.disable();
        }
        this.onLineChanged();
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  /** Quantity already received against each line, by position. */
  protected readonly receivedByLine = signal<number[]>([]);
  protected readonly poNumber = signal('');
  protected readonly amendmentNumber = signal(0);

  protected receivedFor(index: number): number {
    return this.receivedByLine()[index] ?? 0;
  }

  protected addLine(): void {
    this.items.push(
      this.fb.group({
        productId: ['', Validators.required],
        uomId: [''],
        description: [''],
        quantity: [1, Validators.required],
        unitRate: [0, Validators.required],
        discountPercent: [0],
        taxPercent: [0],
        freight: [0],
      }),
    );
    this.onLineChanged();
  }

  protected removeLine(index: number): void {
    this.items.removeAt(index);
    this.onLineChanged();
  }

  /** Prefills rate from the product's standard purchase price as a convenience. */
  protected onProductSelected(index: number, productId: string): void {
    const product = this.products().find((p) => p.id === productId);
    if (!product) return;
    const line = this.items.at(index);
    if (Number(line.get('unitRate')?.value) === 0) {
      line.patchValue({ unitRate: Number(product.standardPurchasePrice) });
    }
    this.onLineChanged();
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      supplierId: raw['supplierId'],
      poDate: raw['poDate'],
      warehouseId: raw['warehouseId'],
      currency: raw['currency'] || 'INR',
      otherCharges: Number(raw['otherCharges']) || 0,
      items: (raw['items'] as Record<string, unknown>[]).map((item) => ({
        productId: item['productId'],
        uomId: (item['uomId'] as string) || undefined,
        description: item['description'] || undefined,
        quantity: Number(item['quantity']),
        unitRate: Number(item['unitRate']),
        discountPercent: Number(item['discountPercent']) || 0,
        taxPercent: Number(item['taxPercent']) || 0,
        freight: Number(item['freight']) || 0,
      })),
    };
    for (const key of ['supplierContact', 'billingAddress', 'shippingAddress', 'paymentTerms', 'deliveryTerms', 'expectedDeliveryDate', 'remarks']) {
      if (raw[key]) payload[key] = raw[key];
    }

    if (this.isAmend) {
      // The supplier and currency are deliberately absent: a different
      // supplier is a different order, not a revision of this one.
      const { supplierId: _supplierId, currency: _currency, ...rest } = payload;
      const amendPayload = { ...rest, reason: (raw['amendReason'] as string) ?? '' };

      const amendment = zodValidate(amendPurchaseOrderSchema, amendPayload);
      if (!amendment.success) {
        applyZodErrors(this.form, { ...amendment.fieldErrors, amendReason: amendment.fieldErrors['reason'] });
        this.form.markAllAsTouched();
        this.toast.error(
          amendment.fieldErrors['reason']?.[0] ?? amendment.fieldErrors['items']?.[0] ?? 'Please correct the highlighted fields.',
        );
        return;
      }
      applyZodErrors(this.form, undefined);

      this.saving.set(true);
      this.poService.amend(this.orderId!, amendment.data).subscribe({
        next: (res) => {
          this.saving.set(false);
          if (res.success) {
            this.toast.success(`Amendment ${res.data.amendmentNumber} recorded — the order is back with approvers.`);
            void this.router.navigate(['/purchase/orders', res.data.id]);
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
      return;
    }

    const validation = zodValidate(createPurchaseOrderSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(validation.fieldErrors['items']?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    const request = this.isEdit
      ? this.poService.update(this.orderId!, validation.data)
      : this.poService.create(validation.data as CreatePurchaseOrderInput);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.isEdit ? 'Purchase order updated.' : `Purchase order ${res.data.poNumber} created.`);
          void this.router.navigate(['/purchase/orders', res.data.id]);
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
    void this.router.navigate(['/purchase/orders']);
  }
}
