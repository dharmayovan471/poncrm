import { Component, computed, inject, signal } from '@angular/core';
import { UomSelectComponent } from '../../../shared/units/uom-select.component';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createSalesQuotationSchema } from '@pon/shared';
import { forkJoin, of } from 'rxjs';
import { switchMap } from 'rxjs/operators';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import type { Contact, Customer, CustomerDivision } from '../../crm/models/customer.models';
import { ContactService, CustomerDivisionService, CustomerService } from '../../crm/services/customer.service';
import { OpportunityService } from '../../crm/services/opportunity.service';
import type { Product } from '../../purchase/models/purchase.models';
import { ProductService } from '../../purchase/services/purchase.service';
import { SalesQuotationService, TermsSetService } from '../services/sales.service';
import type { TermsSet } from '../models/sales.models';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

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
 * Create/edit share this form. Editing is only offered while the quotation
 * is still DRAFT (`SALES_QUOTATION_EDITABLE_STATUSES` on the server) — the
 * detail page's own "Edit" action is hidden otherwise, so reaching here with
 * a non-draft id only happens via a stale link, and the server rejects it.
 */
@Component({
  selector: 'app-quotation-form',
  imports: [UomSelectComponent, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, MoneyPipe, AutoCapitalizeDirective],
  templateUrl: './quotation-form.component.html',
})
export class QuotationFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly quotationService = inject(SalesQuotationService);
  private readonly customerService = inject(CustomerService);
  private readonly divisionService = inject(CustomerDivisionService);
  private readonly contactService = inject(ContactService);
  private readonly opportunityService = inject(OpportunityService);
  private readonly productService = inject(ProductService);
  private readonly termsSetService = inject(TermsSetService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly quotationId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.quotationId !== null && this.quotationId !== 'new';
  /** Set when arriving from an Opportunity's "New Quotation" action — carried through to the create payload and used to prefill customer/division. */
  private readonly opportunityId = this.route.snapshot.queryParamMap.get('opportunityId');
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly customers = signal<Customer[]>([]);
  protected readonly divisions = signal<CustomerDivision[]>([]);
  protected readonly contacts = signal<Contact[]>([]);
  protected readonly products = signal<Product[]>([]);
  /** Saved terms sets a user can load into this quotation's own terms blocks. */
  protected readonly termsSets = signal<TermsSet[]>([]);

  /** Bumped on every line edit so the totals preview recomputes. */
  private readonly linesVersion = signal(0);

  protected readonly form: FormGroup = this.fb.group({
    customerId: ['', Validators.required],
    divisionId: [''],
    contactId: [''],
    quotationDate: [new Date().toISOString().slice(0, 10), Validators.required],
    validUntil: [''],
    orderDiscountPercent: [0],
    shippingCharge: [0],
    otherCharges: [0],
    remarks: [''],

    // --- Printed document fields --------------------------------------------
    documentTitle: [''],
    enquiryNumber: [''],
    customerReference: [''],
    validityDays: [null as number | null],
    introNote: [''],
    footerNote: [''],
    /** Ordered label:value lines — the SPECIAL TERMS block. */
    specialTerms: this.fb.array([]),
    /** Ordered clause strings — the numbered STANDARD TERMS block. */
    standardTerms: this.fb.array([]),
    /** The "Queries to be addressed to" footer entries. */
    queryContacts: this.fb.array([]),

    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }
  protected get specialTerms(): FormArray {
    return this.form.get('specialTerms') as FormArray;
  }
  protected get standardTerms(): FormArray {
    return this.form.get('standardTerms') as FormArray;
  }
  protected get queryContacts(): FormArray {
    return this.form.get('queryContacts') as FormArray;
  }

  protected addSpecialTerm(label = '', value = ''): void {
    this.specialTerms.push(this.fb.group({ label: [label, Validators.required], value: [value] }));
  }
  protected removeSpecialTerm(index: number): void {
    this.specialTerms.removeAt(index);
  }
  protected addStandardTerm(clause = ''): void {
    this.standardTerms.push(this.fb.control(clause, Validators.required));
  }
  protected removeStandardTerm(index: number): void {
    this.standardTerms.removeAt(index);
  }
  protected addQueryContact(name = '', mobile = '', email = ''): void {
    this.queryContacts.push(this.fb.group({ name: [name, Validators.required], mobile: [mobile], email: [email] }));
  }
  protected removeQueryContact(index: number): void {
    this.queryContacts.removeAt(index);
  }

  /**
   * Replaces the editable terms with a saved set's wording. A copy, not a
   * link: the quotation keeps whatever is loaded here even if the set is
   * edited later, which is the point of holding terms on the document.
   */
  protected applyTermsSet(kind: 'SPECIAL' | 'STANDARD', setId: string): void {
    const set = this.termsSets().find((s) => s.id === setId);
    if (!set) return;
    if (kind === 'SPECIAL') {
      this.specialTerms.clear();
      for (const term of set.terms) this.addSpecialTerm(term.label, term.value);
    } else {
      this.standardTerms.clear();
      for (const clause of set.clauses) this.addStandardTerm(clause);
    }
    this.toast.success(`Loaded "${set.name}".`);
  }

  /**
   * A LOCAL PREVIEW ONLY. The server recomputes everything in
   * recalculateSalesTotals() and its result is what gets stored — this
   * exists so the salesperson sees numbers while typing, and the form always
   * re-reads the saved quotation afterwards. Same discipline as the
   * Purchase Order form's own totals preview.
   */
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
    const taxAmount = sum((l) => l.taxAmount);
    const shippingCharge = round(Number(this.form.get('shippingCharge')?.value) || 0);
    const otherCharges = round(Number(this.form.get('otherCharges')?.value) || 0);
    const beforeRounding = round(subtotal - orderDiscountAmount + shippingCharge + otherCharges);
    const grandTotal = Math.round(beforeRounding);

    return {
      lines,
      subtotal,
      discountAmount: sum((l) => l.discountAmount),
      orderDiscountAmount,
      taxAmount,
      shippingCharge,
      otherCharges,
      roundOff: round(grandTotal - beforeRounding),
      grandTotal,
    };
  });

  constructor() {
    this.loadReferenceData();
  }

  /** Re-runs the same bootstrap the constructor did — the only path back from a load failure without leaving the page. */
  protected retry(): void {
    this.state.set('loading');
    this.errorMessage.set(null);
    this.loadReferenceData();
  }

  protected fieldError = fieldError;

  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  protected onLineChanged(): void {
    this.linesVersion.update((v) => v + 1);
  }

  /**
   * Divisions and contacts are scoped to whichever customer is selected —
   * the same "load on change, clear the dependent field" discipline the
   * Lead/Opportunity forms already use for this exact relationship.
   */
  protected onCustomerChanged(): void {
    this.form.patchValue({ divisionId: '', contactId: '' });
    const customerId = this.form.get('customerId')?.value as string;
    if (!customerId) {
      this.divisions.set([]);
      this.contacts.set([]);
      return;
    }
    this.divisionService.list({ customerId, isActive: true, pageSize: 200 }).subscribe({
      next: (res) => { if (res.success) this.divisions.set(res.data.items); },
      error: () => undefined,
    });
    this.contactService.list({ customerId, pageSize: 200 }).subscribe({
      next: (res) => { if (res.success) this.contacts.set(res.data.items); },
      error: () => undefined,
    });
  }

  private loadReferenceData(): void {
    forkJoin({
      customers: this.customerService.list({ pageSize: 200 }),
      products: this.productService.list({ pageSize: 200, isActive: true }),
      termsSets: this.termsSetService.list({ documentType: 'SALES_QUOTATION', isActive: true, pageSize: 100 }),
    }).subscribe({
      next: ({ customers, products, termsSets }) => {
        if (customers.success) this.customers.set(customers.data.items);
        if (products.success) this.products.set(products.data.items);
        if (termsSets.success) this.termsSets.set(termsSets.data.items);

        if (this.isEdit) {
          this.loadQuotation();
        } else if (this.opportunityId) {
          this.prefillFromOpportunity(this.opportunityId);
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

  /** A quotation raised straight from an Opportunity's own customer/division — the opportunity carries no line items to carry across, only its account. */
  private prefillFromOpportunity(opportunityId: string): void {
    this.opportunityService.get(opportunityId).subscribe({
      next: (res) => {
        if (res.success && res.data.customerId) {
          this.form.patchValue({ customerId: res.data.customerId });
          this.onCustomerChanged();
          if (res.data.divisionId) {
            const divisionId = res.data.divisionId;
            this.divisionService.list({ customerId: res.data.customerId, isActive: true, pageSize: 200 }).subscribe({
              next: (divRes) => {
                if (divRes.success) this.divisions.set(divRes.data.items);
                this.form.patchValue({ divisionId });
              },
              error: () => undefined,
            });
          }
        }
        this.addLine();
        this.state.set('ready');
      },
      error: () => {
        this.addLine();
        this.state.set('ready');
      },
    });
  }

  private loadQuotation(): void {
    this.quotationService.get(this.quotationId!).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const q = res.data;
        this.form.patchValue({
          customerId: q.customerId,
          quotationDate: q.quotationDate,
          validUntil: q.validUntil ?? '',
          orderDiscountPercent: Number(q.orderDiscountPercent),
          shippingCharge: Number(q.shippingCharge),
          otherCharges: Number(q.otherCharges),
          remarks: q.remarks ?? '',
          documentTitle: q.documentTitle ?? '',
          enquiryNumber: q.enquiryNumber ?? '',
          customerReference: q.customerReference ?? '',
          validityDays: q.validityDays,
          introNote: q.introNote ?? '',
          footerNote: q.footerNote ?? '',
        });

        this.specialTerms.clear();
        for (const term of q.specialTerms ?? []) this.addSpecialTerm(term.label, term.value);
        this.standardTerms.clear();
        for (const clause of q.standardTerms ?? []) this.addStandardTerm(clause);
        this.queryContacts.clear();
        for (const person of q.queryContacts ?? []) this.addQueryContact(person.name, person.mobile ?? '', person.email ?? '');
        // Divisions/contacts load for the now-known customer, then the
        // stored division/contact ids are applied on top.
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
        this.quotationNumber.set(q.quotationNumber);
        this.onLineChanged();
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected readonly quotationNumber = signal('');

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
      }),
    );
    this.onLineChanged();
  }

  protected removeLine(index: number): void {
    this.items.removeAt(index);
    this.onLineChanged();
  }

  /** Prefills the rate from the product's standard selling price as a convenience — freely overridable. */
  protected onProductSelected(index: number, productId: string): void {
    const product = this.products().find((p) => p.id === productId);
    if (!product) return;
    const line = this.items.at(index);
    if (Number(line.get('unitRate')?.value) === 0) {
      line.patchValue({ unitRate: Number(product.standardSellingPrice) });
    }
    this.onLineChanged();
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      customerId: raw['customerId'],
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
    for (const key of ['divisionId', 'contactId', 'validUntil', 'remarks', 'documentTitle', 'enquiryNumber', 'customerReference', 'introNote', 'footerNote']) {
      if (raw[key]) payload[key] = raw[key];
    }
    if (raw['validityDays'] !== null && raw['validityDays'] !== '' && raw['validityDays'] !== undefined) {
      payload['validityDays'] = Number(raw['validityDays']);
    }

    // Terms blocks are always sent, including when emptied — clearing a block
    // on the form has to clear it on the quotation, which an "only if
    // truthy" guard would silently prevent.
    payload['specialTerms'] = (raw['specialTerms'] as Array<Record<string, string>>).filter((t) => t['label']);
    payload['standardTerms'] = (raw['standardTerms'] as string[]).filter(Boolean);
    payload['queryContacts'] = (raw['queryContacts'] as Array<Record<string, string>>)
      .filter((c) => c['name'])
      .map((c) => ({ name: c['name'], mobile: c['mobile'] || undefined, email: c['email'] || undefined }));
    if (!this.isEdit && this.opportunityId) payload['opportunityId'] = this.opportunityId;

    const validation = zodValidate(createSalesQuotationSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(validation.fieldErrors['items']?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    const request = this.isEdit
      ? this.quotationService.update(this.quotationId!, validation.data)
      : this.quotationService.create(validation.data);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.isEdit ? 'Quotation updated.' : `Quotation ${res.data.quotationNumber} created.`);
          void this.router.navigate(['/sales/quotations', res.data.id]);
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
    void this.router.navigate(['/sales/quotations']);
  }
}
