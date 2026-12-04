import { Component, computed, inject, signal } from '@angular/core';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createSalesInvoiceSchema, type CreateSalesInvoiceInput } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type { UninvoicedDelivery } from '../models/sales.models';
import { SalesInvoiceService } from '../services/sales.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'selecting-delivery' | 'loading' | 'ready' | 'error';

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Invoices are raised against a posted delivery — that is what makes the
 * bill checkable against what actually shipped. Totals are a preview only:
 * the server recomputes everything via recalculateSalesTotals(), the same
 * function Quotation and Sale Order already share.
 */
@Component({
  selector: 'app-invoice-form',
  imports: [UnitPipe, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, MoneyPipe, AutoCapitalizeDirective],
  templateUrl: './invoice-form.component.html',
})
export class InvoiceFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly invoiceService = inject(SalesInvoiceService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly uninvoicedDeliveries = signal<UninvoicedDelivery[]>([]);
  protected readonly deliveryNumber = signal('');
  private readonly context = signal<{ saleOrderId: string; deliveryId: string } | null>(null);
  protected readonly productNames = signal<string[]>([]);

  private readonly linesVersion = signal(0);

  protected readonly form: FormGroup = this.fb.group({
    invoiceDate: [new Date().toISOString().slice(0, 10), Validators.required],
    dueDate: [''],
    orderDiscountPercent: [0],
    shippingCharge: [0],
    otherCharges: [0],
    notes: [''],
    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }

  /** Preview only — the server recomputes every figure. */
  protected readonly totals = computed(() => {
    this.linesVersion();
    let subtotal = 0;
    let tax = 0;
    for (const control of this.items.controls) {
      const v = control.value as Record<string, unknown>;
      const gross = round((Number(v['quantity']) || 0) * (Number(v['unitRate']) || 0));
      const discount = round((gross * (Number(v['discountPercent']) || 0)) / 100);
      const taxable = round(gross - discount);
      const lineTax = round((taxable * (Number(v['taxPercent']) || 0)) / 100);
      subtotal += round(taxable + lineTax);
      tax += lineTax;
    }
    const orderDiscountPercent = round(Number(this.form.get('orderDiscountPercent')?.value) || 0);
    const orderDiscountAmount = round((subtotal * orderDiscountPercent) / 100);
    const shipping = round(Number(this.form.get('shippingCharge')?.value) || 0);
    const other = round(Number(this.form.get('otherCharges')?.value) || 0);
    const before = round(subtotal - orderDiscountAmount + shipping + other);
    const grand = Math.round(before);
    return { subtotal: round(subtotal), orderDiscountAmount, tax: round(tax), shipping, other, roundOff: round(grand - before), grand };
  });

  constructor() {
    this.bootstrap(this.route.snapshot.queryParamMap.get('deliveryId'));
  }

  /** Re-runs the same bootstrap the constructor did — the only path back from a load failure without leaving the page. */
  protected retry(): void {
    this.state.set('loading');
    this.errorMessage.set(null);
    this.bootstrap(this.route.snapshot.queryParamMap.get('deliveryId'));
  }

  protected fieldError = fieldError;

  protected onLineChanged(): void {
    this.linesVersion.update((v) => v + 1);
  }

  protected productName(index: number): string {
    return this.productNames()[index] ?? '';
  }

  private bootstrap(preselectedDeliveryId: string | null): void {
    this.invoiceService.uninvoicedDeliveries().subscribe({
      next: (res) => {
        if (res.success) this.uninvoicedDeliveries.set(res.data);
        if (preselectedDeliveryId) {
          this.selectDelivery(preselectedDeliveryId);
        } else {
          this.state.set('selecting-delivery');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected selectDelivery(deliveryId: string): void {
    if (!deliveryId) return;
    this.state.set('loading');
    this.invoiceService.fromDelivery(deliveryId).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const { delivery, lines, alreadyInvoicedAs } = res.data;
        if (alreadyInvoicedAs) {
          this.errorMessage.set(`Delivery ${delivery.deliveryNumber} has already been invoiced as ${alreadyInvoicedAs}.`);
          this.state.set('error');
          return;
        }

        this.deliveryNumber.set(delivery.deliveryNumber);
        this.context.set({ saleOrderId: delivery.saleOrderId, deliveryId: delivery.id });

        this.items.clear();
        for (const line of lines) {
          this.items.push(
            this.fb.group({
              productId: [line.productId],
              // Defaults to the full delivered quantity — the server caps it there too.
              quantity: [Number(line.quantity), Validators.required],
              unitRate: [Number(line.unitRate), Validators.required],
              discountPercent: [0],
              taxPercent: [0],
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
      saleOrderId: ctx.saleOrderId,
      deliveryId: ctx.deliveryId,
      invoiceDate: raw['invoiceDate'],
      orderDiscountPercent: Number(raw['orderDiscountPercent']) || 0,
      shippingCharge: Number(raw['shippingCharge']) || 0,
      otherCharges: Number(raw['otherCharges']) || 0,
      items: (raw['items'] as Record<string, unknown>[]).map((item) => ({
        productId: item['productId'],
        quantity: Number(item['quantity']),
        unitRate: Number(item['unitRate']),
        discountPercent: Number(item['discountPercent']) || 0,
        taxPercent: Number(item['taxPercent']) || 0,
      })),
    };
    for (const key of ['dueDate', 'notes']) {
      if (raw[key]) payload[key] = raw[key];
    }

    const validation = zodValidate(createSalesInvoiceSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(validation.fieldErrors['items']?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    this.invoiceService.createAndIssue(validation.data as CreateSalesInvoiceInput).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`${res.data.invoiceNumber} issued.`);
          void this.router.navigate(['/sales/invoices', res.data.id]);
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
    void this.router.navigate(['/sales/invoices']);
  }
}
