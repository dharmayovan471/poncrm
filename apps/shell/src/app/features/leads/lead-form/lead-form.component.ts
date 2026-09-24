import { Component, EventEmitter, Input, OnChanges, Output, type SimpleChanges, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { Observable } from 'rxjs';
import {
  createLeadSchema,
  updateLeadSchema,
  CUSTOMER_CATEGORIES,
  type ApiResponse,
  type CreateLeadInput,
  type CustomerCategory,
} from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { uniqueNumberValidator } from '../../../core/validation/unique-number.validator';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { Lead } from '../models/lead.models';
import { LeadService } from '../services/lead.service';
import { CrmMasterService } from '../../crm/services/crm-master.service';
import type { CrmMasterRow } from '../../crm/models/crm-master.models';
import type { TenantUserListItem } from '../../settings/models/tenant-user.models';
import { TenantUserService } from '../../settings/services/tenant-user.service';
import type { Country, District, State } from '../../../core/api/geo.service';
import { GeoService } from '../../../core/api/geo.service';
import type { Customer, CustomerDivision } from '../../crm/models/customer.models';
import { CustomerDivisionService, CustomerService } from '../../crm/services/customer.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';
import { CustomerSearchComponent } from '../../../shared/components/customer-search/customer-search.component';

function emptyToUndefined(value: string | null | undefined): string | undefined {
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? undefined : trimmed;
}

/**
 * Single reactive form used both to create a lead (`/leads/new`) and to edit
 * one in place (embedded in the lead detail's Overview tab). Validates
 * client-side with the exact same Zod schema the backend enforces before
 * submitting, and surfaces server-side field errors identically.
 */
@Component({
  selector: 'app-lead-form',
  imports: [FormsModule, ReactiveFormsModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective, CustomerSearchComponent],
  templateUrl: './lead-form.component.html',
  styleUrl: './lead-form.component.scss',
})
export class LeadFormComponent implements OnChanges {
  @Input() mode: 'create' | 'edit' = 'create';
  @Input() lead: Lead | null = null;

  @Output() readonly saved = new EventEmitter<Lead>();
  @Output() readonly cancelled = new EventEmitter<void>();

  private readonly fb = inject(FormBuilder);
  private readonly leadService = inject(LeadService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  private readonly masterService = inject(CrmMasterService);
  private readonly userService = inject(TenantUserService);
  private readonly geoService = inject(GeoService);
  private readonly customerService = inject(CustomerService);
  private readonly divisionService = inject(CustomerDivisionService);

  // The tenant owns these lists, so they are loaded rather than hardcoded.
  protected readonly temperatures = signal<CrmMasterRow[]>([]);
  protected readonly leadSources = signal<CrmMasterRow[]>([]);
  protected readonly industries = signal<CrmMasterRow[]>([]);
  protected readonly territories = signal<CrmMasterRow[]>([]);
  /** Active employees only — Lead Owner is an employee, never free text. */
  protected readonly users = signal<TenantUserListItem[]>([]);
  protected readonly countries = signal<Country[]>([]);
  protected readonly states = signal<State[]>([]);
  protected readonly districts = signal<District[]>([]);
  /** The currently-selected customer, chosen via the Advanced Customer Search — never a full pre-loaded list, since tenants can have 1,000+ customers. */
  protected readonly selectedCustomer = signal<Customer | null>(null);
  protected readonly divisions = signal<CustomerDivision[]>([]);
  protected readonly showAddDivision = signal(false);
  protected newDivisionCode = '';
  protected newDivisionName = '';
  protected readonly saving = signal(false);

  constructor() {
    this.loadMasters();
  }

  /**
   * Active rows only: a source a tenant has retired should not be offered on
   * new leads, though existing leads keep pointing at it.
   */
  private loadMasters(): void {
    const active = { pageSize: 200, isActive: true, sortBy: 'sortOrder' as const, sortDir: 'asc' as const };
    this.masterService.list('lead-temperatures', active).subscribe({
      next: (res) => { if (res.success) this.temperatures.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('lead-sources', active).subscribe({
      next: (res) => { if (res.success) this.leadSources.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('industries', active).subscribe({
      next: (res) => { if (res.success) this.industries.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('territories', active).subscribe({
      next: (res) => { if (res.success) this.territories.set(res.data.items); },
      error: () => undefined,
    });
    this.userService.list({ pageSize: 200, isActive: true }).subscribe({
      next: (res) => { if (res.success) this.users.set(res.data.items); },
      error: () => undefined,
    });
    this.geoService.countries({ pageSize: 300 }).subscribe({
      next: (res) => { if (res.success) this.countries.set(res.data); },
      error: () => undefined,
    });
  }

  /** Cascading: picking a customer loads its divisions and clears whatever division was previously chosen. */
  protected onCustomerChanged(customer: Customer | null): void {
    this.selectedCustomer.set(customer);
    this.form.patchValue({ customerId: customer?.id ?? '', divisionId: '' });
    this.showAddDivision.set(false);
    if (!customer) {
      this.divisions.set([]);
      return;
    }
    this.divisionService.list({ customerId: customer.id, isActive: true, pageSize: 200 }).subscribe({
      next: (res) => { if (res.success) this.divisions.set(res.data.items); },
      error: () => undefined,
    });
  }

  protected startAddDivision(): void {
    this.newDivisionCode = '';
    this.newDivisionName = '';
    this.showAddDivision.set(true);
  }

  protected saveNewDivision(): void {
    const customerId = this.form.get('customerId')?.value as string;
    if (!customerId) {
      this.toast.error('Select a customer first.');
      return;
    }
    if (!this.newDivisionCode.trim() || !this.newDivisionName.trim()) {
      this.toast.error('Division code and name are required.');
      return;
    }
    this.divisionService.create({ customerId, divisionCode: this.newDivisionCode.trim(), divisionName: this.newDivisionName.trim(), isActive: true }).subscribe({
      next: (res) => {
        if (res.success) {
          this.toast.success(`${res.data.divisionName} added.`);
          this.divisions.update((list) => [...list, res.data]);
          this.form.patchValue({ divisionId: res.data.id });
          this.showAddDivision.set(false);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  /** Cascading: picking a country loads its states and clears whatever state/district was previously chosen. */
  protected onCountryChanged(): void {
    const countryId = this.form.get('countryId')?.value as string;
    this.form.patchValue({ stateId: '', districtId: '' });
    this.districts.set([]);
    if (!countryId) {
      this.states.set([]);
      return;
    }
    this.geoService.states({ countryId, pageSize: 300 }).subscribe({
      next: (res) => { if (res.success) this.states.set(res.data); },
      error: () => undefined,
    });
  }

  /** Cascading: picking a state loads its districts (backend-filtered) and clears whatever district was previously chosen. */
  protected onStateChanged(): void {
    const stateId = this.form.get('stateId')?.value as string;
    this.form.patchValue({ districtId: '' });
    if (!stateId) {
      this.districts.set([]);
      return;
    }
    this.geoService.districts({ stateId, isActive: true, pageSize: 300 }).subscribe({
      next: (res) => { if (res.success) this.districts.set(res.data); },
      error: () => undefined,
    });
  }
  protected readonly formError = signal<string | null>(null);

  protected readonly customerCategories = CUSTOMER_CATEGORIES;

  private static readonly CUSTOMER_CATEGORY_LABELS: Record<CustomerCategory, string> = {
    NEW_CUSTOMER: 'New Customer',
    EX_CUSTOMER: 'Ex-Customer',
    REPEAT_LEAD: 'Repeat Lead',
  };

  protected customerCategoryLabel(value: CustomerCategory): string {
    return LeadFormComponent.CUSTOMER_CATEGORY_LABELS[value];
  }

  /**
   * Auto (locked, keeps whatever number the record already has) vs Manual
   * (editable, checked live for duplicates). Editing an existing lead always
   * starts on Manual with its current number shown, since that number
   * already exists — switching back to Auto here does not renumber the
   * lead, it just re-locks the field (see `setNumberType`).
   */
  protected readonly numberType = signal<'AUTO' | 'MANUAL'>('AUTO');

  protected setNumberType(type: 'AUTO' | 'MANUAL'): void {
    this.numberType.set(type);
    const control = this.form.get('leadNumber');
    if (!control) return;
    if (type === 'AUTO') control.disable();
    else control.enable();
  }

  protected readonly form = this.fb.group({
    leadName: [''],
    companyName: [''],
    leadNumber: [
      { value: '', disabled: true },
      [],
      [uniqueNumberValidator((v) => this.leadService.checkNumber(v, this.lead?.id), 'Lead number')],
    ],
    customerId: [''],
    customerCategory: [''],
    divisionId: [''],
    contactPerson: [''],
    email: [''],
    mobile: [''],
    alternateMobile: [''],
    leadSourceId: [''],
    leadTemperatureId: [''],
    industryId: [''],
    territoryId: [''],
    assignedTo: [''],
    productInterest: [''],
    expectedValue: [null as number | null],
    expectedClosingDate: [''],
    addressLine1: [''],
    city: [''],
    state: [''],
    country: [''],
    countryId: [''],
    stateId: [''],
    districtId: [''],
    gstNumber: [''],
    panNumber: [''],
    district: [''],
    postalCode: [''],
    latitude: [null as number | null],
    longitude: [null as number | null],
    remarks: [''],
  });

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['lead'] && this.lead) {
      this.patchFromLead(this.lead);
    }
  }

  private resetAfterSave = false;

  protected error(name: string): string | null {
    return fieldError(this.form.get(name));
  }

  protected hasError(name: string): boolean {
    return this.error(name) !== null;
  }

  protected submit(): void {
    this.resetAfterSave = false;
    this.runSubmit(false);
  }

  /** Create mode only: saves the current lead, then clears the form so another can be entered without leaving the page. */
  protected submitAndNew(): void {
    this.resetAfterSave = true;
    this.runSubmit(false);
  }

  protected onCancel(): void {
    if (this.mode === 'edit' && this.lead) {
      this.patchFromLead(this.lead);
      applyZodErrors(this.form, undefined);
      this.formError.set(null);
    }
    this.cancelled.emit();
  }

  private runSubmit(confirmDuplicate: boolean): void {
    if (this.numberType() === 'MANUAL' && !this.form.get('leadNumber')?.value?.trim()) {
      this.toast.error('Enter a Lead No., or switch to Auto Number.');
      return;
    }
    if (this.form.get('leadNumber')?.pending) {
      this.toast.error('Still checking the Lead No. — try again in a moment.');
      return;
    }
    if (this.hasError('leadNumber')) {
      this.toast.error(this.error('leadNumber')!);
      return;
    }

    const raw = this.form.getRawValue();
    const payload: CreateLeadInput = {
      leadName: (raw.leadName ?? '').trim(),
      // Only sent when Manual — Auto means "leave the existing number alone",
      // the same convention the backend's `updateLead` treats a blank as.
      leadNumber: this.numberType() === 'MANUAL' ? emptyToUndefined(raw.leadNumber) : undefined,
      companyName: emptyToUndefined(raw.companyName),
      customerId: emptyToUndefined(raw.customerId),
      // Typed as required (the schema rejects an empty selection with a
      // "Customer Type is required" message via `zodValidate` below) — an
      // unselected '' is cast through rather than typed `| undefined` so
      // this object literal still satisfies `CreateLeadInput`.
      customerCategory: (raw.customerCategory || '') as CustomerCategory,
      divisionId: emptyToUndefined(raw.divisionId),
      contactPerson: emptyToUndefined(raw.contactPerson),
      email: raw.email ?? '',
      mobile: emptyToUndefined(raw.mobile),
      alternateMobile: emptyToUndefined(raw.alternateMobile),
      leadSourceId: emptyToUndefined(raw.leadSourceId),
      leadTemperatureId: emptyToUndefined(raw.leadTemperatureId),
      industryId: emptyToUndefined(raw.industryId),
      territoryId: emptyToUndefined(raw.territoryId),
      assignedTo: emptyToUndefined(raw.assignedTo),
      productInterest: emptyToUndefined(raw.productInterest),
      expectedValue: raw.expectedValue ?? undefined,
      expectedClosingDate: emptyToUndefined(raw.expectedClosingDate),
      addressLine1: emptyToUndefined(raw.addressLine1),
      city: emptyToUndefined(raw.city),
      state: emptyToUndefined(raw.state),
      country: emptyToUndefined(raw.country),
      countryId: emptyToUndefined(raw.countryId),
      stateId: emptyToUndefined(raw.stateId),
      districtId: emptyToUndefined(raw.districtId),
      gstNumber: emptyToUndefined(raw.gstNumber),
      panNumber: emptyToUndefined(raw.panNumber),
      district: emptyToUndefined(raw.district),
      postalCode: emptyToUndefined(raw.postalCode),
      latitude: raw.latitude ?? undefined,
      longitude: raw.longitude ?? undefined,
      remarks: emptyToUndefined(raw.remarks),
    };

    const request$ = this.mode === 'create' ? this.buildCreateRequest(payload, confirmDuplicate) : this.buildUpdateRequest(payload);
    if (!request$) return;

    applyZodErrors(this.form, undefined);
    this.formError.set(null);
    this.saving.set(true);

    request$.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          if (this.resetAfterSave) {
            this.toast.success('Lead created. Ready for the next one.');
            this.form.reset({});
            applyZodErrors(this.form, undefined);
          } else {
            this.toast.success(this.mode === 'create' ? 'Lead created.' : 'Lead updated.');
            this.saved.emit(res.data);
          }
        } else if (res.error.fieldErrors) {
          applyZodErrors(this.form, res.error.fieldErrors);
          this.formError.set('Please fix the highlighted fields.');
        } else {
          this.formError.set(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        const info = extractApiError(err);
        if (info.status === 409 && this.mode === 'create') {
          this.handleDuplicate(info.message);
          return;
        }
        if (info.fieldErrors) {
          applyZodErrors(this.form, info.fieldErrors);
          this.formError.set('Please fix the highlighted fields.');
        } else {
          this.toast.error(info.message);
        }
      },
    });
  }

  private buildCreateRequest(payload: CreateLeadInput, confirmDuplicate: boolean): Observable<ApiResponse<Lead>> | null {
    const validation = zodValidate(createLeadSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.formError.set('Please fix the highlighted fields.');
      return null;
    }
    return this.leadService.create({ ...validation.data, confirmDuplicate });
  }

  private buildUpdateRequest(payload: CreateLeadInput): Observable<ApiResponse<Lead>> | null {
    const validation = zodValidate(updateLeadSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.formError.set('Please fix the highlighted fields.');
      return null;
    }
    return this.leadService.update((this.lead as Lead).id, validation.data);
  }

  private handleDuplicate(message: string): void {
    confirmDialog(this.dialog, {
      title: 'Possible duplicate lead',
      message: `${message} — Create anyway?`,
      confirmLabel: 'Create anyway',
      cancelLabel: 'Cancel',
    }).subscribe((confirmed) => {
      if (confirmed) {
        this.runSubmit(true);
      }
    });
  }

  private patchFromLead(lead: Lead): void {
    // Editing always starts on Manual — the lead already has a real number,
    // there is nothing to "auto-generate" here, only whether the user is
    // allowed to change it right now.
    this.setNumberType('MANUAL');
    this.form.patchValue({
      leadName: lead.leadName,
      leadNumber: lead.leadNumber,
      companyName: lead.companyName ?? '',
      customerId: lead.customerId ?? '',
      customerCategory: lead.customerCategory ?? '',
      divisionId: lead.divisionId ?? '',
      contactPerson: lead.contactPerson ?? '',
      email: lead.email ?? '',
      mobile: lead.mobile ?? '',
      alternateMobile: lead.alternateMobile ?? '',
      leadSourceId: lead.leadSourceId ?? '',
      leadTemperatureId: lead.leadTemperatureId ?? '',
      industryId: lead.industryId ?? '',
      territoryId: lead.territoryId ?? '',
      assignedTo: lead.assignedTo ?? '',
      productInterest: lead.productInterest ?? '',
      expectedValue: lead.expectedValue,
      expectedClosingDate: lead.expectedClosingDate ? lead.expectedClosingDate.slice(0, 10) : '',
      addressLine1: lead.addressLine1 ?? '',
      city: lead.city ?? '',
      state: lead.state ?? '',
      country: lead.country ?? '',
      countryId: lead.countryId ?? '',
      stateId: lead.stateId ?? '',
      districtId: lead.districtId ?? '',
      gstNumber: lead.gstNumber ?? '',
      panNumber: lead.panNumber ?? '',
      district: lead.district ?? '',
      postalCode: lead.postalCode ?? '',
      latitude: lead.latitude === null ? null : Number(lead.latitude),
      longitude: lead.longitude === null ? null : Number(lead.longitude),
      remarks: lead.remarks ?? '',
    });

    this.states.set([]);
    this.districts.set([]);
    if (lead.countryId) {
      this.geoService.states({ countryId: lead.countryId, pageSize: 300 }).subscribe({
        next: (res) => { if (res.success) this.states.set(res.data); },
        error: () => undefined,
      });
    }
    if (lead.stateId) {
      this.geoService.districts({ stateId: lead.stateId, isActive: true, pageSize: 300 }).subscribe({
        next: (res) => { if (res.success) this.districts.set(res.data); },
        error: () => undefined,
      });
    }

    this.divisions.set([]);
    this.showAddDivision.set(false);
    this.selectedCustomer.set(null);
    if (lead.customerId) {
      this.divisionService.list({ customerId: lead.customerId, isActive: true, pageSize: 200 }).subscribe({
        next: (res) => { if (res.success) this.divisions.set(res.data.items); },
        error: () => undefined,
      });
      this.customerService.get(lead.customerId).subscribe({
        next: (res) => { if (res.success) this.selectedCustomer.set(res.data); },
        error: () => undefined,
      });
    }
  }
}
