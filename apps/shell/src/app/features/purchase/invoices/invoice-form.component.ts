import { Component, computed, inject, signal } from '@angular/core';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { PAYMENT_TERMS, createInvoiceSchema, type CreateInvoiceInput } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { UninvoicedGrn } from '../models/invoice.models';
import { PurchaseInvoiceService } from '../services/invoice.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'selecting-grn' | 'loading' | 'ready' | 'error';

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Invoices are raised against a posted goods receipt — that is what makes the
 * bill checkable against what actually arrived. The GST split is decided by
 * the server from the supplier's state, so no tax-head choice appears here.
 */
@Component({
  selector: 'app-invoice-form',
  imports: [UnitPipe, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './invoice-form.component.html',
})
export class InvoiceFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly invoiceService = inject(PurchaseInvoiceService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly paymentTermOptions = PAYMENT_TERMS;

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly uninvoicedGrns = signal<UninvoicedGrn[]>([]);
  protected readonly grnNumber = signal('');
  private readonly context = signal<{ supplierId: string; purchaseOrderId?: string; warehouseId?: string; grnId: string } | null>(null);
  protected readonly productNames = signal<string[]>([]);

  private readonly linesVersion = signal(0);

  protected readonly form: FormGroup = this.fb.group({
    invoiceDate: [new Date().toISOString().slice(0, 10), Validators.required],
    supplierInvoiceNumber: [''],
    dueDate: [''],
    currency: ['INR'],
    paymentTerms: [''],
    creditDays: [0],
    freightAmount: [0],
    otherCharges: [0],
    notes: [''],
    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }

  /** Preview only — the server recomputes every figure, including the tax split. */
  protected readonly totals = computed(() => {
    this.linesVersion();
    let taxable = 0;
    let tax = 0;
    for (const control of this.items.controls) {
      const v = control.value as Record<string, unknown>;
      const gross = round((Number(v['quantity']) || 0) * (Number(v['unitRate']) || 0));
      const discount = round((gross * (Number(v['discountPercent']) || 0)) / 100);
      const lineTaxable = round(gross - discount);
      taxable += lineTaxable;
      tax += round((lineTaxable * (Number(v['taxPercent']) || 0)) / 100);
      tax += round((lineTaxable * (Number(v['cessPercent']) || 0)) / 100);
    }
    const freight = round(Number(this.form.get('freightAmount')?.value) || 0);
    const other = round(Number(this.form.get('otherCharges')?.value) || 0);
    const before = round(round(taxable) + round(tax) + freight + other);
    const grand = Math.round(before);
    return { taxable: round(taxable), tax: round(tax), freight, other, roundOff: round(grand - before), grand };
  });

  constructor() {
    this.bootstrap(this.route.snapshot.queryParamMap.get('grnId'));
  }

  protected fieldError = fieldError;

  protected onLineChanged(): void {
    this.linesVersion.update((v) => v + 1);
  }

  protected productName(index: number): string {
    return this.productNames()[index] ?? '';
  }

  private bootstrap(preselectedGrnId: string | null): void {
    this.invoiceService.uninvoicedGrns().subscribe({
      next: (res) => {
        if (res.success) this.uninvoicedGrns.set(res.data);
        if (preselectedGrnId) {
          this.selectGrn(preselectedGrnId);
        } else {
          this.state.set('selecting-grn');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected selectGrn(grnId: string): void {
    if (!grnId) return;
    this.state.set('loading');
    this.invoiceService.fromGrn(grnId).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const { grn, lines, alreadyInvoicedAs } = res.data;
        if (alreadyInvoicedAs) {
          this.errorMessage.set(`Receipt ${grn.grnNumber} has already been invoiced as ${alreadyInvoicedAs}.`);
          this.state.set('error');
          return;
        }

        this.grnNumber.set(grn.grnNumber);
        this.context.set({
          grnId: grn.id,
          supplierId: grn.supplierId,
          purchaseOrderId: grn.purchaseOrderId,
          warehouseId: grn.warehouseId,
        });
        this.form.patchValue({ supplierInvoiceNumber: grn.supplierInvoiceNumber ?? '' });

        this.items.clear();
        for (const line of lines) {
          this.items.push(
            this.fb.group({
              productId: [line.productId],
              hsnSacCode: [line.hsnSacCode ?? ''],
              // Only accepted units were taken, so only those are billable.
              quantity: [Number(line.quantity), Validators.required],
              unitRate: [Number(line.unitRate), Validators.required],
              discountPercent: [0],
              taxPercent: [0],
              cessPercent: [0],
            }),
          );
        }
        this.productNames.set(lines.map((l) => `${l.productName} (${l.sku})`));
        this.onLineChanged();
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected submit(): void {
    const ctx = this.context();
    if (!ctx) return;

    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      supplierId: ctx.supplierId,
      grnId: ctx.grnId,
      purchaseOrderId: ctx.purchaseOrderId,
      warehouseId: ctx.warehouseId,
      invoiceDate: raw['invoiceDate'],
      currency: raw['currency'] || 'INR',
      freightAmount: Number(raw['freightAmount']) || 0,
      otherCharges: Number(raw['otherCharges']) || 0,
      items: (raw['items'] as Record<string, unknown>[]).map((item) => {
        const line: Record<string, unknown> = {
          productId: item['productId'],
          quantity: Number(item['quantity']),
          unitRate: Number(item['unitRate']),
          discountPercent: Number(item['discountPercent']) || 0,
          taxPercent: Number(item['taxPercent']) || 0,
          cessPercent: Number(item['cessPercent']) || 0,
        };
        if (item['hsnSacCode']) line['hsnSacCode'] = item['hsnSacCode'];
        return line;
      }),
    };
    for (const key of ['supplierInvoiceNumber', 'dueDate', 'paymentTerms', 'notes']) {
      if (raw[key]) payload[key] = raw[key];
    }
    if (raw['creditDays'] !== null && raw['creditDays'] !== '') payload['creditDays'] = Number(raw['creditDays']);

    const validation = zodValidate(createInvoiceSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(validation.fieldErrors['items']?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    this.invoiceService.create(validation.data as CreateInvoiceInput).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`${res.data.invoiceNumber} created.`);
          void this.router.navigate(['/purchase/invoices', res.data.id]);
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
    void this.router.navigate(['/purchase/invoices']);
  }
}
