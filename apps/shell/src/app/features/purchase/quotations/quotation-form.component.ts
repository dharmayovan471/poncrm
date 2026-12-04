import { Component, computed, inject, signal } from '@angular/core';
import { UomSelectComponent } from '../../../shared/units/uom-select.component';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { PAYMENT_TERMS, createQuotationSchema, type CreateQuotationInput } from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { RfqListRow } from '../models/procurement.models';
import type { Product, Supplier } from '../models/purchase.models';
import { QuotationService, RfqService } from '../services/procurement.service';
import { ProductService, SupplierService } from '../services/purchase.service';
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
  selector: 'app-quotation-form',
  imports: [UomSelectComponent, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './quotation-form.component.html',
})
export class QuotationFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly quotationService = inject(QuotationService);
  private readonly rfqService = inject(RfqService);
  private readonly productService = inject(ProductService);
  private readonly supplierService = inject(SupplierService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly paymentTermOptions = PAYMENT_TERMS;

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly products = signal<Product[]>([]);
  protected readonly suppliers = signal<Supplier[]>([]);
  protected readonly rfqs = signal<RfqListRow[]>([]);

  private readonly linesVersion = signal(0);

  protected readonly form: FormGroup = this.fb.group({
    supplierId: ['', Validators.required],
    rfqId: [''],
    quotationDate: [new Date().toISOString().slice(0, 10), Validators.required],
    supplierReference: [''],
    validUntil: [''],
    currency: ['INR'],
    paymentTerms: [''],
    deliveryTerms: [''],
    deliveryDays: [null as number | null],
    otherCharges: [0],
    remarks: [''],
    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }

  /**
   * A LOCAL PREVIEW ONLY — the server recalculates every figure from the same
   * inputs when the quotation is saved, and its result is what gets stored.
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
    this.bootstrap();
  }

  protected fieldError = fieldError;

  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  protected onLineChanged(): void {
    this.linesVersion.update((v) => v + 1);
  }

  private bootstrap(): void {
    const rfqId = this.route.snapshot.queryParamMap.get('rfqId');
    const supplierId = this.route.snapshot.queryParamMap.get('supplierId');

    forkJoin({
      products: this.productService.list({ pageSize: 100, isActive: true }),
      suppliers: this.supplierService.list({ pageSize: 100, status: 'ACTIVE' }),
      rfqs: this.rfqService.list({ pageSize: 100 }),
    }).subscribe({
      next: ({ products, suppliers, rfqs }) => {
        if (products.success) this.products.set(products.data.items);
        if (suppliers.success) this.suppliers.set(suppliers.data.items);
        if (rfqs.success) this.rfqs.set(rfqs.data.items);

        if (supplierId) this.form.patchValue({ supplierId });

        if (rfqId) {
          this.form.patchValue({ rfqId });
          this.loadRfqLines(rfqId);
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

  /** Pre-loads the quotation's lines from the RFQ being answered. */
  protected onRfqSelected(rfqId: string): void {
    if (!rfqId) return;
    this.loadRfqLines(rfqId);
  }

  private loadRfqLines(rfqId: string): void {
    this.rfqService.get(rfqId).subscribe({
      next: (res) => {
        if (res.success) {
          this.items.clear();
          for (const item of res.data.items) {
            this.items.push(
              this.fb.group({
                productId: [item.productId, Validators.required],
              uomId: [(item as { uomId?: string | null }).uomId ?? ''],
                description: [item.description ?? ''],
                quantity: [Number(item.requestedQuantity), Validators.required],
                unitRate: [0, Validators.required],
                discountPercent: [0],
                taxPercent: [0],
                freight: [0],
              }),
            );
          }
          if (this.items.length === 0) this.addLine();
          this.onLineChanged();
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

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      supplierId: raw['supplierId'],
      quotationDate: raw['quotationDate'],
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
    for (const key of ['rfqId', 'supplierReference', 'validUntil', 'paymentTerms', 'deliveryTerms', 'remarks']) {
      if (raw[key]) payload[key] = raw[key];
    }
    if (raw['deliveryDays'] !== null && raw['deliveryDays'] !== '') {
      payload['deliveryDays'] = Number(raw['deliveryDays']);
    }

    const validation = zodValidate(createQuotationSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(validation.fieldErrors['items']?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    this.quotationService.create(validation.data as CreateQuotationInput).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`${res.data.quotationNumber} recorded.`);
          const rfqId = res.data.rfqId;
          void this.router.navigate(rfqId ? ['/purchase/rfqs', rfqId] : ['/purchase/quotations']);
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
    void this.router.navigate(['/purchase/quotations']);
  }
}