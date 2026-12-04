import { Component, computed, inject, signal } from '@angular/core';
import { UomSelectComponent } from '../../../shared/units/uom-select.component';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createSaleOrderSchema } from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { MoneyPipe, QuantityPipe } from '../../../shared/pipes/money.pipe';
import type { Contact, Customer, CustomerDivision } from '../../crm/models/customer.models';
import { ContactService, CustomerDivisionService, CustomerService } from '../../crm/services/customer.service';
import { OpportunityService } from '../../crm/services/opportunity.service';
import type { Product, Warehouse } from '../../purchase/models/purchase.models';
import { ProductService, WarehouseService } from '../../purchase/services/purchase.service';
import { MasterRegistryService } from '../../settings/setup-master/services/master-registry.service';
import { SaleOrderService } from '../services/sales.service';
import { addFromOpportunitiesDialog } from './add-from-opportunities-dialog.component';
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

/** Create/edit share this form. Editing is only offered while the order is still DRAFT (`SALE_ORDER_EDITABLE_STATUSES`). */
@Component({
  selector: 'app-sale-order-form',
  imports: [UomSelectComponent, ReactiveFormsModule,
    MatButtonModule,
    MatIconModule,
    MatCheckboxModule,
    MatProgressSpinnerModule,
    BreadcrumbComponent,
    MoneyPipe,
    QuantityPipe, AutoCapitalizeDirective],
  templateUrl: './sale-order-form.component.html',
})
export class SaleOrderFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly orderService = inject(SaleOrderService);
  private readonly customerService = inject(CustomerService);
  private readonly divisionService = inject(CustomerDivisionService);
  private readonly contactService = inject(ContactService);
  private readonly productService = inject(ProductService);
  private readonly masterService = inject(MasterRegistryService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly opportunityService = inject(OpportunityService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly orderId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.orderId !== null && this.orderId !== 'new';
  /** Set when arriving from an Opportunity's "New Sale Order" action — carried through to the create payload and used to prefill customer/division. */
  private readonly opportunityId = this.route.snapshot.queryParamMap.get('opportunityId');
  /** Every enquiry this order will be linked to — the one it was started from, plus any pulled in via "Add from Enquiries". */
  protected readonly linkedOpportunityIds = signal<string[]>([]);
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly customers = signal<Customer[]>([]);
  protected readonly divisions = signal<CustomerDivision[]>([]);
  protected readonly contacts = signal<Contact[]>([]);
  protected readonly products = signal<Product[]>([]);
  /** Delivery Type master (SINGLE / PARTIAL / …) — printed on the order sheet. */
  protected readonly deliveryTypes = signal<Array<{ id: string; name: string }>>([]);
  protected readonly warehouses = signal<Warehouse[]>([]);

  private readonly linesVersion = signal(0);

  protected readonly form: FormGroup = this.fb.group({
    customerId: ['', Validators.required],
    divisionId: [''],
    contactId: [''],
    orderDate: [new Date().toISOString().slice(0, 10), Validators.required],
    expectedDeliveryDate: [''],
    warehouseId: ['', Validators.required],
    billingAddress: [''],
    shippingAddress: [''],
    orderDiscountPercent: [0],
    shippingCharge: [0],
    otherCharges: [0],
    allowBackorder: [false],
    remarks: [''],

    // --- Printed document fields (see the customer's own order sheet) -------
    customerPoNumber: [''],
    customerPoDate: [''],
    enquiryNumber: [''],
    enquiryDate: [''],
    amendmentReference: [''],
    deliveryTypeId: [''],
    poScheduleDate: [''],
    commitmentDate: [''],
    deliveryTerm: [''],
    warrantyTerms: [''],
    drawingApprovalDate: [''],
    swoNumber: [''],
    swoScheduleDate: [''],
    pwoNumber: [''],
    pwoScheduleDate: [''],
    dapNumber: [''],
    proformaInvoiceNumber: [''],
    proformaInvoiceDate: [''],
    pbgPsdRequired: [false],
    ldApplicable: [false],
    rmClearanceRequired: [false],
    pdiRequired: [false],
    faiRequired: [false],
    /** Freight as a percent of the pre-tax goods value, taxed at its own rate. */
    freightPercent: [null as number | null],
    freightTaxPercent: [null as number | null],

    // Ship-To / Bill-To as printed. Flattened here and assembled into the
    // party blocks on submit — a nested FormGroup per party would double the
    // template for no gain at this size.
    shipToName: [''],
    shipToAddress: [''],
    shipToGst: [''],
    shipToPoc: [''],
    shipToContact: [''],
    shipToEmail: [''],
    billToName: [''],
    billToAddress: [''],
    billToGst: [''],
    billToPoc: [''],
    billToContact: [''],
    billToEmail: [''],

    items: this.fb.array([]),
  });

  protected get items(): FormArray {
    return this.form.get('items') as FormArray;
  }

  /**
   * A LOCAL PREVIEW ONLY — the server recomputes everything in
   * recalculateSalesTotals() and its result is what gets stored. Same
   * discipline as the Quotation form's own totals preview.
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
      /** Pre-tax sum of the lines — the "Net" column's total. */
      taxableSubtotal: sum((l) => l.taxable),
      discountAmount: sum((l) => l.discountAmount),
      orderDiscountAmount,
      taxAmount,
      shippingCharge,
      otherCharges,
      roundOff: round(grandTotal - beforeRounding),
      grandTotal,
    };
  });

  /** Ordered quantity across every line, shown in the item table's foot. */
  protected readonly totalQuantity = computed(() => {
    this.linesVersion();
    return this.items.controls.reduce((acc, c) => acc + (Number((c.value as Record<string, unknown>)['quantity']) || 0), 0);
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
      warehouses: this.warehouseService.list({ pageSize: 100, isActive: true }),
      deliveryTypes: this.masterService.list('delivery-types', { pageSize: 100, isActive: true }),
    }).subscribe({
      next: ({ customers, products, warehouses, deliveryTypes }) => {
        if (customers.success) this.customers.set(customers.data.items);
        if (products.success) this.products.set(products.data.items);
        if (warehouses.success) this.warehouses.set(warehouses.data.items);
        if (deliveryTypes.success) this.deliveryTypes.set(deliveryTypes.data.items.map((t) => ({ id: t.id, name: t.name })));

        if (this.isEdit) {
          this.loadOrder();
        } else if (this.opportunityId) {
          this.linkedOpportunityIds.set([this.opportunityId]);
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

  /**
   * Pulls the requirement lines of one or more of this customer's other
   * enquiries into this order, linking every one of them to it — several
   * enquiries shipped on a single order is routine, and this is where that
   * consolidation happens.
   */
  protected addFromOpportunities(): void {
    const customerId = this.form.get('customerId')?.value as string;
    if (!customerId) {
      this.toast.error('Select a customer first.');
      return;
    }
    const customerName = this.customers().find((c) => c.id === customerId)?.customerName ?? 'this customer';

    addFromOpportunitiesDialog(this.dialog, { customerId, customerName }).subscribe((result) => {
      if (!result) return;

      // A blank starter line would otherwise fail validation alongside the real ones.
      if (this.items.length === 1 && !this.items.at(0).get('productId')?.value) this.items.removeAt(0);

      for (const line of result.lines) {
        this.items.push(
          this.fb.group({
            productId: [line.productId, Validators.required],
              uomId: [(line as { uomId?: string | null }).uomId ?? ''],
            description: [line.description ?? ''],
            quantity: [line.quantity, Validators.required],
            unitRate: [line.unitRate, Validators.required],
            discountPercent: [0],
            taxPercent: [0],
          }),
        );
      }
      this.linkedOpportunityIds.update((ids) => [...new Set([...ids, ...result.opportunityIds])]);
      this.onLineChanged();
      this.toast.success(`Added ${result.lines.length} line(s) from ${result.opportunityIds.length} enquiry(ies).`);
    });
  }

  /** A sale order raised straight from an Opportunity's own customer/division — the opportunity carries no line items to carry across, only its account. */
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

  private loadOrder(): void {
    this.orderService.get(this.orderId!).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const o = res.data;
        this.form.patchValue({
          customerId: o.customerId,
          orderDate: o.orderDate,
          expectedDeliveryDate: o.expectedDeliveryDate ?? '',
          warehouseId: o.warehouseId,
          billingAddress: o.billingAddress ?? '',
          shippingAddress: o.shippingAddress ?? '',
          orderDiscountPercent: Number(o.orderDiscountPercent),
          shippingCharge: Number(o.shippingCharge),
          otherCharges: Number(o.otherCharges),
          allowBackorder: o.allowBackorder,
          remarks: o.remarks ?? '',

          customerPoNumber: o.customerPoNumber ?? '',
          customerPoDate: o.customerPoDate ?? '',
          enquiryNumber: o.enquiryNumber ?? '',
          enquiryDate: o.enquiryDate ?? '',
          amendmentReference: o.amendmentReference ?? '',
          deliveryTypeId: o.deliveryTypeId ?? '',
          poScheduleDate: o.poScheduleDate ?? '',
          commitmentDate: o.commitmentDate ?? '',
          deliveryTerm: o.deliveryTerm ?? '',
          warrantyTerms: o.warrantyTerms ?? '',
          drawingApprovalDate: o.drawingApprovalDate ?? '',
          swoNumber: o.swoNumber ?? '',
          swoScheduleDate: o.swoScheduleDate ?? '',
          pwoNumber: o.pwoNumber ?? '',
          pwoScheduleDate: o.pwoScheduleDate ?? '',
          dapNumber: o.dapNumber ?? '',
          proformaInvoiceNumber: o.proformaInvoiceNumber ?? '',
          proformaInvoiceDate: o.proformaInvoiceDate ?? '',
          pbgPsdRequired: o.pbgPsdRequired,
          ldApplicable: o.ldApplicable,
          rmClearanceRequired: o.rmClearanceRequired,
          pdiRequired: o.pdiRequired,
          faiRequired: o.faiRequired,
          freightPercent: o.freightPercent === null ? null : Number(o.freightPercent),
          freightTaxPercent: o.freightTaxPercent === null ? null : Number(o.freightTaxPercent),

          shipToName: o.shipToParty?.name ?? '',
          shipToAddress: o.shipToParty?.address ?? '',
          shipToGst: o.shipToParty?.gstNumber ?? '',
          shipToPoc: o.shipToParty?.pocName ?? '',
          shipToContact: o.shipToParty?.contactNumber ?? '',
          shipToEmail: o.shipToParty?.email ?? '',
          billToName: o.billToParty?.name ?? '',
          billToAddress: o.billToParty?.address ?? '',
          billToGst: o.billToParty?.gstNumber ?? '',
          billToPoc: o.billToParty?.pocName ?? '',
          billToContact: o.billToParty?.contactNumber ?? '',
          billToEmail: o.billToParty?.email ?? '',
        });
        this.divisionService.list({ customerId: o.customerId, isActive: true, pageSize: 200 }).subscribe({
          next: (res) => {
            if (res.success) this.divisions.set(res.data.items);
            this.form.patchValue({ divisionId: o.divisionId ?? '' });
          },
          error: () => undefined,
        });
        this.contactService.list({ customerId: o.customerId, pageSize: 200 }).subscribe({
          next: (res) => {
            if (res.success) this.contacts.set(res.data.items);
            this.form.patchValue({ contactId: o.contactId ?? '' });
          },
          error: () => undefined,
        });

        this.items.clear();
        for (const item of o.items) {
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
        this.orderNumber.set(o.orderNumber);
        this.onLineChanged();
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected readonly orderNumber = signal('');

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
      orderDate: raw['orderDate'],
      warehouseId: raw['warehouseId'],
      orderDiscountPercent: Number(raw['orderDiscountPercent']) || 0,
      shippingCharge: Number(raw['shippingCharge']) || 0,
      otherCharges: Number(raw['otherCharges']) || 0,
      allowBackorder: !!raw['allowBackorder'],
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
    for (const key of ['divisionId', 'contactId', 'expectedDeliveryDate', 'billingAddress', 'shippingAddress', 'remarks']) {
      if (raw[key]) payload[key] = raw[key];
    }

    // Document/contractual fields: only send what was filled in, so a blank
    // box never overwrites a value already on the order.
    for (const key of [
      'customerPoNumber', 'customerPoDate', 'enquiryNumber', 'enquiryDate', 'amendmentReference',
      'deliveryTypeId', 'poScheduleDate', 'commitmentDate', 'deliveryTerm', 'warrantyTerms',
      'drawingApprovalDate', 'swoNumber', 'swoScheduleDate', 'pwoNumber', 'pwoScheduleDate',
      'dapNumber', 'proformaInvoiceNumber', 'proformaInvoiceDate',
    ]) {
      if (raw[key]) payload[key] = raw[key];
    }
    for (const key of ['pbgPsdRequired', 'ldApplicable', 'rmClearanceRequired', 'pdiRequired', 'faiRequired']) {
      payload[key] = !!raw[key];
    }
    for (const key of ['freightPercent', 'freightTaxPercent']) {
      if (raw[key] !== null && raw[key] !== '' && raw[key] !== undefined) payload[key] = Number(raw[key]);
    }

    // A party block is only sent when it has a name — the print view falls
    // back to the customer record otherwise, so a half-filled block would be
    // worse than none.
    const party = (prefix: 'shipTo' | 'billTo') => {
      const name = raw[`${prefix}Name`] as string;
      if (!name) return undefined;
      return {
        name,
        address: (raw[`${prefix}Address`] as string) || '',
        gstNumber: (raw[`${prefix}Gst`] as string) || undefined,
        pocName: (raw[`${prefix}Poc`] as string) || undefined,
        contactNumber: (raw[`${prefix}Contact`] as string) || undefined,
        email: (raw[`${prefix}Email`] as string) || undefined,
      };
    };
    const shipTo = party('shipTo');
    const billTo = party('billTo');
    if (shipTo) payload['shipToParty'] = shipTo;
    if (billTo) payload['billToParty'] = billTo;
    if (!this.isEdit && this.linkedOpportunityIds().length > 0) {
      payload['sourceOpportunityIds'] = this.linkedOpportunityIds();
    }

    const validation = zodValidate(createSaleOrderSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(validation.fieldErrors['items']?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    const request = this.isEdit ? this.orderService.update(this.orderId!, validation.data) : this.orderService.create(validation.data);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.isEdit ? 'Sale order updated.' : `Sale order ${res.data.orderNumber} created.`);
          void this.router.navigate(['/sales/orders', res.data.id]);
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
    void this.router.navigate(['/sales/orders']);
  }
}
