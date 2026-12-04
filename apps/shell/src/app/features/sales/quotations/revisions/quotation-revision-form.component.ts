import { Component, computed, inject, signal } from '@angular/core';
import { UomSelectComponent } from '../../../../shared/units/uom-select.component';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createQuotationRevisionSchema } from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../../core/api/api-error.util';
import { ToastService } from '../../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../../shared/components/breadcrumb/breadcrumb.component';
import type { Contact, CustomerDivision } from '../../../crm/models/customer.models';
import { ContactService, CustomerDivisionService } from '../../../crm/services/customer.service';
import type { Product } from '../../../purchase/models/purchase.models';
import { ProductService } from '../../../purchase/services/purchase.service';
import type { SalesQuotation } from '../../models/sales.models';
import { QuotationRevisionService, SalesQuotationService } from '../../services/sales.service';
import { AutoCapitalizeDirective } from '../../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

interface LineTotals {
  gross: number;
  discountAmount: number;
  taxable: number;
  taxAmount: number;
  lineTotal: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Cuts a new revision of a quotation that has left DRAFT. Deliberately its
 * own page rather than reusing QuotationFormComponent's edit mode — a
 * revision has a different meaning (it snapshots and replaces, never
 * silently patches, per spec §2) and needs the Reason field the plain edit
 * form has no place for. The item-editing mechanics below intentionally
 * mirror QuotationFormComponent's own FormArray/totals-preview logic; kept
 * separate rather than shared, since the two forms diverge in what they
 * submit and this scope did not warrant extracting a shared base.
 */
@Component({
  selector: 'app-quotation-revision-form',
  imports: [UomSelectComponent, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './quotation-revision-form.component.html',
})
export class QuotationRevisionFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly quotationService = inject(SalesQuotationService);
  private readonly revisionService = inject(QuotationRevisionService);
  private readonly divisionService = inject(CustomerDivisionService);
  private readonly contactService = inject(ContactService);
  private readonly productService = inject(ProductService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly quotationId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly quotation = signal<SalesQuotation | null>(null);

  protected readonly divisions = signal<CustomerDivision[]>([]);
  protected readonly contacts = signal<Contact[]>([]);
  protected readonly products = signal<Product[]>([]);

  private readonly linesVersion = signal(0);

  protected readonly form: FormGroup = this.fb.group({
    reason: ['', Validators.required],
    divisionId: [''],
    contactId: [''],
    quotationDate: ['', Validators.required],
    validUntil: [''],
    orderDiscountPercent: [0],
    shippingCharge: [0],
    otherCharges: [0],
    remarks: [''],
    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }

  /** Local preview only — the server recomputes and persists via recalculateSalesTotals(), exactly like QuotationFormComponent's own preview. */
  protected readonly totals = computed(() => {
    this.linesVersion();
    const lines: LineTotals[] = this.items.controls.map((control) => {
      const v = control.value as Record<string, unknown>;
      const quantity = Number(v['quantity']) || 0;
      const unitRate = Number(v['unitRate']) || 0;
      const discountPercent = Number(v['discountPercent']) || 0;
      const taxPercent = Number(v['taxPercent']) || 0;
      const gross = round(quantity * unitRate);
      const discountAmount = round((gross * discountPercent) / 100);
      const taxable = round(gross - discountAmount);
      const taxAmount = round((taxable * taxPercent) / 100);
      return { gross, discountAmount, taxable, taxAmount, lineTotal: round(taxable + taxAmount) };
    });
    const sum = (pick: (l: LineTotals) => number) => round(lines.reduce((acc, l) => acc + pick(l), 0));
    const subtotal = sum((l) => l.lineTotal);
    const orderDiscountPercent = round(Number(this.form.get('orderDiscountPercent')?.value) || 0);
    const orderDiscountAmount = round((subtotal * orderDiscountPercent) / 100);
    const shippingCharge = round(Number(this.form.get('shippingCharge')?.value) || 0);
    const otherCharges = round(Number(this.form.get('otherCharges')?.value) || 0);
    const beforeRounding = round(subtotal - orderDiscountAmount + shippingCharge + otherCharges);
    const grandTotal = Math.round(beforeRounding);
    return {
      lines,
      subtotal,
      discountAmount: sum((l) => l.discountAmount),
      orderDiscountAmount,
      taxAmount: sum((l) => l.taxAmount),
      shippingCharge,
      otherCharges,
      roundOff: round(grandTotal - beforeRounding),
      grandTotal,
    };
  });

  constructor() {
    this.load();
  }

  protected fieldError = fieldError;
  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }
  protected onLineChanged(): void {
    this.linesVersion.update((v) => v + 1);
  }

  private load(): void {
    forkJoin({
      quotation: this.quotationService.get(this.quotationId),
      products: this.productService.list({ pageSize: 200, isActive: true }),
    }).subscribe({
      next: ({ quotation, products }) => {
        if (!quotation.success) {
          this.errorMessage.set(quotation.error.message);
          this.state.set('error');
          return;
        }
        if (products.success) this.products.set(products.data.items);

        const q = quotation.data;
        this.quotation.set(q);
        this.form.patchValue({
          quotationDate: q.quotationDate,
          validUntil: q.validUntil ?? '',
          orderDiscountPercent: Number(q.orderDiscountPercent),
          shippingCharge: Number(q.shippingCharge),
          otherCharges: Number(q.otherCharges),
          remarks: q.remarks ?? '',
        });

        this.divisionService.list({ customerId: q.customerId, isActive: true, pageSize: 200 }).subscribe({
          next: (res) => {
            if (res.success) this.divisions.set(res.data.items);
            this.form.patchValue({ divisionId: q.divisionId ?? '' });
          },
          error: () => undefined,
        });
        this.contactService.list({ customerId: q.customerId, pageSize: 200 }).subscribe({
          next: (res) => {
            if (res.success) this.contacts.set(res.data.items);
            this.form.patchValue({ contactId: q.contactId ?? '' });
          },
          error: () => undefined,
        });

        this.items.clear();
        for (const item of q.items) {
          this.items.push(
            this.fb.group({
              productId: [item.productId, Validators.required],
              uomId: [(item as { uomId?: string | null }).uomId ?? ''],
              description: [item.description ?? ''],
              quantity: [Number(item.quantity), Validators.required],
              unitRate: [Number(item.unitRate), Validators.required],
              discountPercent: [Number(item.discountPercent)],
              taxPercent: [Number(item.taxPercent)],
            }),
          );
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

  protected addLine(): void {
    this.items.push(this.fb.group({ productId: ['', Validators.required],
        uomId: [''], description: [''], quantity: [1, Validators.required], unitRate: [0, Validators.required], discountPercent: [0], taxPercent: [0] }));
    this.onLineChanged();
  }

  protected removeLine(index: number): void {
    this.items.removeAt(index);
    this.onLineChanged();
  }

  protected onProductSelected(index: number, productId: string): void {
    const product = this.products().find((p) => p.id === productId);
    if (!product) return;
    const line = this.items.at(index);
    if (Number(line.get('unitRate')?.value) === 0) line.patchValue({ unitRate: Number(product.standardSellingPrice) });
    this.onLineChanged();
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      reason: raw['reason'],
      quotationDate: raw['quotationDate'],
      orderDiscountPercent: Number(raw['orderDiscountPercent']) || 0,
      shippingCharge: Number(raw['shippingCharge']) || 0,
      otherCharges: Number(raw['otherCharges']) || 0,
      items: (raw['items'] as Record<string, unknown>[]).map((item) => ({
        productId: item['productId'],
        uomId: (item['uomId'] as string) || undefined,
        description: item['description'] || undefined,
        quantity: Number(item['quantity']),
        unitRate: Number(item['unitRate']),
        discountPercent: Number(item['discountPercent']) || 0,
        taxPercent: Number(item['taxPercent']) || 0,
      })),
    };
    for (const key of ['divisionId', 'contactId', 'validUntil', 'remarks']) {
      if (raw[key]) payload[key] = raw[key];
    }

    const validation = zodValidate(createQuotationRevisionSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(validation.fieldErrors['items']?.[0] ?? validation.fieldErrors['reason']?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    this.revisionService.create(this.quotationId, validation.data).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`Revision ${String(res.data.revisionNumber).padStart(2, '0')} created.`);
          void this.router.navigate(['/sales/quotations', this.quotationId]);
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
    void this.router.navigate(['/sales/quotations', this.quotationId]);
  }
}
