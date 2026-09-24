import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { CUSTOMER_STATUSES, createCustomerSchema } from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import type { Country, State } from '../../../core/api/geo.service';
import { GeoService } from '../../../core/api/geo.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { uniqueNumberValidator } from '../../../core/validation/unique-number.validator';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { CurrencyService, PaymentTermService } from '../../purchase/services/currency.service';
import type { PriceListRow } from '../../sales/models/sales.models';
import { PriceListService } from '../../sales/services/sales.service';
import type { Currency, PaymentTerm } from '../../purchase/models/currency.models';
import type { CrmMasterRow } from '../models/crm-master.models';
import { CrmMasterService } from '../services/crm-master.service';
import { CustomerService } from '../services/customer.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-customer-form',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './customer-form.component.html',
})
export class CustomerFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly customerService = inject(CustomerService);
  private readonly masterService = inject(CrmMasterService);
  private readonly currencyService = inject(CurrencyService);
  private readonly priceListService = inject(PriceListService);
  private readonly paymentTermService = inject(PaymentTermService);
  private readonly geoService = inject(GeoService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);

  protected readonly customerId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.customerId !== null && this.customerId !== 'new';

  protected readonly statuses = CUSTOMER_STATUSES;
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly customerTypes = signal<CrmMasterRow[]>([]);
  protected readonly industries = signal<CrmMasterRow[]>([]);
  protected readonly origins = signal<CrmMasterRow[]>([]);
  protected readonly sectors = signal<CrmMasterRow[]>([]);
  protected readonly territories = signal<CrmMasterRow[]>([]);
  protected readonly currencies = signal<Currency[]>([]);
  protected readonly paymentTerms = signal<PaymentTerm[]>([]);
  protected readonly priceLists = signal<PriceListRow[]>([]);

  protected readonly countries = signal<Country[]>([]);
  protected readonly contactStates = signal<State[]>([]);
  protected readonly factoryStates = signal<State[]>([]);
  protected readonly sameAsContact = signal(false);

  /**
   * Auto (system-numbered, field locked) vs Manual (user types their own,
   * checked live for duplicates). Create starts on Auto; `loadCustomer`
   * switches an existing record to Manual with its current code shown,
   * since that code already exists — switching back to Auto there does not
   * renumber the account, it just re-locks the field.
   */
  protected readonly numberType = signal<'AUTO' | 'MANUAL'>('AUTO');

  protected setNumberType(type: 'AUTO' | 'MANUAL'): void {
    this.numberType.set(type);
    const control = this.form.get('customerCode');
    if (!control) return;
    if (type === 'AUTO') {
      control.disable();
      if (!this.isEdit) control.setValue('');
    } else {
      control.enable();
    }
  }

  protected readonly form: FormGroup = this.fb.group({
    customerName: ['', [Validators.required, Validators.maxLength(255)]],
    customerCode: [
      { value: '', disabled: true },
      [],
      [uniqueNumberValidator((v) => this.customerService.checkNumber(v, this.isEdit ? this.customerId! : undefined), 'Customer code')],
    ],
    legalName: [''],
    tradeName: [''],
    shortCode: [''],
    customerTypeId: [''],
    industryId: [''],
    originId: [''],
    sectorId: [''],
    companyName: [''],
    email: [''],
    mobile: [''],
    phone: [''],
    website: [''],
    taxNumber: [''],
    gstNumber: [''],
    panNumber: [''],
    addressLine1: [''],
    addressLine2: [''],
    city: [''],
    district: [''],
    state: [''],
    country: [''],
    postalCode: [''],
    countryId: [''],
    stateId: [''],
    addressContactNumber: [''],
    addressEmail: [''],
    latitude: [null as number | null],
    longitude: [null as number | null],

    factoryAddressLine1: [''],
    factoryAddressLine2: [''],
    factoryCity: [''],
    factoryDistrict: [''],
    factoryCountryId: [''],
    factoryStateId: [''],
    factoryPostalCode: [''],
    factoryContactNumber: [''],
    factoryEmail: [''],
    factoryLatitude: [null as number | null],
    factoryLongitude: [null as number | null],

    territoryId: [''],
    paymentTermId: [''],
    currencyId: [''],
    creditLimit: [null as number | null],
    priceListId: [''],
    status: ['ACTIVE'],
    remarks: [''],
  });

  constructor() {
    this.loadReferenceData();
    this.geoService.countries({ pageSize: 300 }).subscribe({
      next: (res) => { if (res.success) this.countries.set(res.data); },
      error: () => undefined,
    });
  }

  protected fieldError = fieldError;

  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  /** Cascading state list for whichever address block's country just changed — the other block's list is untouched. */
  protected onCountryChanged(block: 'contact' | 'factory'): void {
    const countryId = this.form.get(block === 'contact' ? 'countryId' : 'factoryCountryId')?.value as string;
    this.form.patchValue({ [block === 'contact' ? 'stateId' : 'factoryStateId']: '' });
    const target = block === 'contact' ? this.contactStates : this.factoryStates;
    if (!countryId) {
      target.set([]);
      return;
    }
    this.geoService.states({ countryId, pageSize: 300 }).subscribe({
      next: (res) => { if (res.success) target.set(res.data); },
      error: () => undefined,
    });
  }

  /**
   * A one-time snapshot copy, not an ongoing link — ticking the box again
   * after editing the factory fields re-copies over those edits, but nothing
   * keeps the two in sync afterwards (per the spec: "must remain
   * independently editable... do not permanently link").
   */
  protected onSameAsContactChanged(checked: boolean): void {
    this.sameAsContact.set(checked);
    if (!checked) return;
    const v = this.form.getRawValue() as Record<string, unknown>;
    this.form.patchValue({
      factoryAddressLine1: v['addressLine1'],
      factoryAddressLine2: v['addressLine2'],
      factoryCity: v['city'],
      factoryDistrict: v['district'],
      factoryCountryId: v['countryId'],
      factoryStateId: v['stateId'],
      factoryPostalCode: v['postalCode'],
      factoryContactNumber: v['addressContactNumber'],
      factoryEmail: v['addressEmail'],
      factoryLatitude: v['latitude'],
      factoryLongitude: v['longitude'],
    });
    this.factoryStates.set(this.contactStates());
  }

  /** No Google Maps API key is configured yet — this needs no key, it's a plain deep link, not an API call. */
  protected mapsUrl(block: 'contact' | 'factory'): string | null {
    const v = this.form.getRawValue() as Record<string, unknown>;
    const lat = v[block === 'contact' ? 'latitude' : 'factoryLatitude'];
    const lng = v[block === 'contact' ? 'longitude' : 'factoryLongitude'];
    if (lat && lng) return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

    const countryId = v[block === 'contact' ? 'countryId' : 'factoryCountryId'] as string;
    const stateId = v[block === 'contact' ? 'stateId' : 'factoryStateId'] as string;
    const stateName = (block === 'contact' ? this.contactStates() : this.factoryStates()).find((s) => s.id === stateId)?.name;
    const countryName = this.countries().find((c) => c.id === countryId)?.name;

    const parts = block === 'contact'
      ? [v['addressLine1'], v['city'], stateName, countryName]
      : [v['factoryAddressLine1'], v['factoryCity'], stateName, countryName];
    const query = parts.filter((p) => !!p).join(', ');
    return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : null;
  }

  /**
   * Client-side heuristic only, offered when the field is still empty — the
   * server's own `suggestShortCode()` (same algorithm) plus the unique index
   * are what actually enforce correctness on save.
   */
  protected suggestShortCode(): void {
    if (this.form.get('shortCode')?.value) return;
    const name = (this.form.get('customerName')?.value as string) ?? '';
    if (!name.trim()) return;

    const stopWords = new Set(['private', 'limited', 'pvt', 'ltd', 'llp', 'inc', 'corp', 'corporation', 'company', 'co', 'the', 'and']);
    const words = name
      .toUpperCase()
      .replace(/[^A-Za-z\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w && !stopWords.has(w.toLowerCase()));
    if (words.length === 0) return;
    const suggestion = words.length === 1 ? words[0]!.slice(0, 10) : words.slice(0, 3).map((w) => w.slice(0, 4)).join('').slice(0, 15);
    this.form.patchValue({ shortCode: suggestion });
  }

  private loadReferenceData(): void {
    // Deliberately outside the forkJoin below: viewing price lists is its own
    // permission, and a 403 here must leave the rest of the customer form
    // working rather than failing it whole. The field simply shows no options.
    this.priceListService.list({ pageSize: 200, isActive: true }).subscribe({
      next: (res) => {
        if (res.success) this.priceLists.set(res.data.items);
      },
      error: () => this.priceLists.set([]),
    });

    const active = { pageSize: 200, isActive: true, sortBy: 'sortOrder' as const, sortDir: 'asc' as const };
    forkJoin({
      types: this.masterService.list('customer-types', active),
      industries: this.masterService.list('industries', active),
      origins: this.masterService.list('customer-origins', active),
      sectors: this.masterService.list('customer-sectors', active),
      territories: this.masterService.list('territories', active),
      currencies: this.currencyService.list({ pageSize: 100, isActive: true }),
      terms: this.paymentTermService.list({ pageSize: 100, isActive: true }),
    }).subscribe({
      next: ({ types, industries, origins, sectors, territories, currencies, terms }) => {
        if (types.success) this.customerTypes.set(types.data.items);
        if (industries.success) this.industries.set(industries.data.items);
        if (origins.success) this.origins.set(origins.data.items);
        if (sectors.success) this.sectors.set(sectors.data.items);
        if (territories.success) this.territories.set(territories.data.items);
        if (currencies.success) this.currencies.set(currencies.data.items);
        if (terms.success) this.paymentTerms.set(terms.data.items);

        if (this.isEdit) this.loadCustomer();
        else this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  private loadCustomer(): void {
    this.customerService.get(this.customerId!).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const c = res.data;
        this.form.patchValue({
          customerName: c.customerName,
          customerCode: c.customerCode,
          legalName: c.legalName ?? '',
          tradeName: c.tradeName ?? '',
          shortCode: c.shortCode ?? '',
          customerTypeId: c.customerTypeId ?? '',
          industryId: c.industryId ?? '',
          originId: c.originId ?? '',
          sectorId: c.sectorId ?? '',
          companyName: c.companyName ?? '',
          email: c.email ?? '',
          mobile: c.mobile ?? '',
          phone: c.phone ?? '',
          website: c.website ?? '',
          taxNumber: c.taxNumber ?? '',
          gstNumber: c.gstNumber ?? '',
          panNumber: c.panNumber ?? '',
          addressLine1: c.addressLine1 ?? '',
          addressLine2: c.addressLine2 ?? '',
          city: c.city ?? '',
          district: c.district ?? '',
          state: c.state ?? '',
          country: c.country ?? '',
          postalCode: c.postalCode ?? '',
          countryId: c.countryId ?? '',
          stateId: c.stateId ?? '',
          addressContactNumber: c.addressContactNumber ?? '',
          addressEmail: c.addressEmail ?? '',
          latitude: c.latitude === null ? null : Number(c.latitude),
          longitude: c.longitude === null ? null : Number(c.longitude),
          factoryAddressLine1: c.factoryAddressLine1 ?? '',
          factoryAddressLine2: c.factoryAddressLine2 ?? '',
          factoryCity: c.factoryCity ?? '',
          factoryDistrict: c.factoryDistrict ?? '',
          factoryCountryId: c.factoryCountryId ?? '',
          factoryStateId: c.factoryStateId ?? '',
          factoryPostalCode: c.factoryPostalCode ?? '',
          factoryContactNumber: c.factoryContactNumber ?? '',
          factoryEmail: c.factoryEmail ?? '',
          factoryLatitude: c.factoryLatitude === null ? null : Number(c.factoryLatitude),
          factoryLongitude: c.factoryLongitude === null ? null : Number(c.factoryLongitude),
          territoryId: c.territoryId ?? '',
          paymentTermId: c.paymentTermId ?? '',
          currencyId: c.currencyId ?? '',
          creditLimit: c.creditLimit === null ? null : Number(c.creditLimit),
          priceListId: c.priceListId ?? '',
          status: c.status,
          remarks: c.remarks ?? '',
        });
        // Editing always starts on Manual — the customer already has a real
        // code, there is nothing to "auto-generate" here, only whether the
        // user is allowed to change it right now.
        this.setNumberType('MANUAL');
        if (c.countryId) this.geoService.states({ countryId: c.countryId, pageSize: 300 }).subscribe({ next: (r) => { if (r.success) this.contactStates.set(r.data); } });
        if (c.factoryCountryId) this.geoService.states({ countryId: c.factoryCountryId, pageSize: 300 }).subscribe({ next: (r) => { if (r.success) this.factoryStates.set(r.data); } });
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected cancel(): void {
    void this.router.navigate(this.isEdit ? ['/crm/customers', this.customerId] : ['/crm/customers']);
  }

  /** Builds the payload, dropping blanks so optional fields stay absent. */
  private buildPayload(confirmDuplicate = false): Record<string, unknown> {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      customerName: raw['customerName'],
      status: raw['status'],
    };
    for (const key of [
      'legalName', 'tradeName', 'customerTypeId', 'industryId', 'originId', 'sectorId', 'companyName', 'email', 'mobile', 'phone', 'website', 'taxNumber', 'gstNumber', 'panNumber',
      'addressLine1', 'addressLine2', 'city', 'district', 'state', 'country', 'postalCode', 'countryId', 'stateId', 'addressContactNumber', 'addressEmail',
      'factoryAddressLine1', 'factoryAddressLine2', 'factoryCity', 'factoryDistrict', 'factoryCountryId', 'factoryStateId', 'factoryPostalCode', 'factoryContactNumber', 'factoryEmail',
      'territoryId', 'paymentTermId', 'currencyId', 'remarks',
    ]) {
      if (raw[key]) payload[key] = raw[key];
    }
    // Sent even when blank, unlike the loop above: an empty value is how the
    // user moves an account back onto the default list, so dropping it would
    // make the assignment impossible to undo.
    if (this.isEdit || raw['priceListId']) payload['priceListId'] = raw['priceListId'] ?? '';
    // Only sent when Manual — Auto means "leave the existing/auto-assigned
    // code alone", the same convention the backend's `updateCustomer` (and,
    // for a fresh record, `createCustomer`'s own "blank means auto-number")
    // treats a missing value as.
    if (this.numberType() === 'MANUAL' && raw['customerCode']) payload['customerCode'] = raw['customerCode'];
    if (raw['shortCode']) payload['shortCode'] = raw['shortCode'];
    if (raw['creditLimit'] !== null && raw['creditLimit'] !== '') payload['creditLimit'] = Number(raw['creditLimit']);
    for (const key of ['latitude', 'longitude', 'factoryLatitude', 'factoryLongitude']) {
      if (raw[key] !== null && raw[key] !== '') payload[key] = Number(raw[key]);
    }
    if (confirmDuplicate) payload['confirmDuplicate'] = true;
    return payload;
  }

  protected submit(confirmDuplicate = false): void {
    if (this.numberType() === 'MANUAL' && !this.form.get('customerCode')?.value?.trim()) {
      this.toast.error('Enter a Customer Code, or switch to Auto Number.');
      return;
    }
    if (this.form.get('customerCode')?.pending) {
      this.toast.error('Still checking the Customer Code — try again in a moment.');
      return;
    }
    if (this.hasError('customerCode')) {
      this.toast.error(fieldError(this.form.get('customerCode'))!);
      return;
    }

    const payload = this.buildPayload(confirmDuplicate);

    const validation = zodValidate(createCustomerSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(Object.values(validation.fieldErrors)[0]?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    const request = this.isEdit
      ? this.customerService.update(this.customerId!, validation.data)
      : this.customerService.create(validation.data);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.isEdit ? 'Customer updated.' : `${res.data.customerName} created.`);
          void this.router.navigate(['/crm/customers', res.data.id]);
        } else {
          applyZodErrors(this.form, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        const apiError = extractApiError(err);

        // A duplicate is a warning, not a wall: offer to proceed rather than
        // making the user mangle the name to get past it.
        if (apiError.message.startsWith('Possible duplicate')) {
          confirmDialog(this.dialog, {
            title: 'Possible duplicate',
            // The server message already opens with "Possible duplicate:";
            // repeating it under a heading of the same name reads badly.
            message: `${apiError.message.replace(/^Possible duplicate:\s*/i, '')}. Create this customer anyway?`,
            confirmLabel: 'Create anyway',
          }).subscribe((confirmed) => {
            if (confirmed) this.submit(true);
          });
          return;
        }

        applyZodErrors(this.form, apiError.fieldErrors);
        this.toast.error(apiError.message);
      },
    });
  }
}
