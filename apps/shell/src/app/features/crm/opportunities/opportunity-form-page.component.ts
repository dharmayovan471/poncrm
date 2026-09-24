import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import {
  FOLLOWUP_TYPES,
  CUSTOMER_CATEGORIES,
  createOpportunitySchema,
  type CreateLeadFollowUpInput,
  type CustomerCategory,
  type FollowUpType,
} from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { GeoService, type Country, type District, type State } from '../../../core/api/geo.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { uniqueNumberValidator } from '../../../core/validation/unique-number.validator';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { LeadFollowUpService } from '../../leads/services/lead-follow-up.service';
import type { Product } from '../../purchase/models/purchase.models';
import { ProductService } from '../../purchase/services/purchase.service';
import type { TenantUserListItem } from '../../settings/models/tenant-user.models';
import { TenantUserService } from '../../settings/services/tenant-user.service';
import type { CrmMasterRow } from '../models/crm-master.models';
import type { Customer, CustomerDivision } from '../models/customer.models';
import type { Opportunity } from '../models/opportunity.models';
import { AttachmentService } from '../services/attachment.service';
import { ContactService, CustomerDivisionService, CustomerService } from '../services/customer.service';
import { CrmMasterService } from '../services/crm-master.service';
import { OpportunityService } from '../services/opportunity.service';
import { ProductRequirementService } from '../services/product-requirement.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';
import { CustomerSearchComponent } from '../../../shared/components/customer-search/customer-search.component';

/** A requirement line staged in memory — it has nothing to attach to until the deal itself exists. */
interface StagedProduct {
  localId: string;
  productTypeId: string;
  productId: string;
  /** Read-only, auto-populated from the selected product's own SKU/case-model-number — never set directly by the user. */
  sku: string | null;
  quantity: number | null;
  estimatedUnitPrice: number | null;
  description: string;
}

/** A staged Commercial/Technical contact person. */
interface StagedContact {
  contactName: string;
  designation: string;
  mobile: string;
  email: string;
}

type WizardStep = 'deal' | 'contact' | 'requirement' | 'location' | 'tax' | 'followup' | 'attachments' | 'review';
const STEPS: Array<{ key: WizardStep; label: string }> = [
  { key: 'deal', label: 'Opportunity Information' },
  { key: 'contact', label: 'Contact Information' },
  { key: 'requirement', label: 'Business Requirement' },
  { key: 'location', label: 'Location' },
  { key: 'tax', label: 'Tax / Business Details' },
  { key: 'followup', label: 'Follow-up' },
  { key: 'attachments', label: 'Attachments' },
  { key: 'review', label: 'Review' },
];

/** Which step renders each control, so a validation failure lands where the offending field is actually visible. */
const FIELD_TO_STEP: Record<string, WizardStep> = {
  opportunityName: 'deal',
  companyName: 'deal',
  customerId: 'deal',
  divisionId: 'deal',
  sourceId: 'deal',
  industryId: 'deal',
  temperatureId: 'deal',
  assignedTo: 'deal',
  stageId: 'deal',
  expectedValue: 'deal',
  probabilityPercent: 'deal',
  expectedClosingDate: 'deal',
  territoryId: 'deal',
  contactPerson: 'contact',
  email: 'contact',
  mobile: 'contact',
  alternateMobile: 'contact',
  productInterest: 'requirement',
  remarks: 'requirement',
  qualificationNotes: 'requirement',
  addressLine1: 'location',
  city: 'location',
  district: 'location',
  state: 'location',
  country: 'location',
  countryId: 'location',
  stateId: 'location',
  districtId: 'location',
  postalCode: 'location',
  gstNumber: 'tax',
  panNumber: 'tax',
};

const DRAFT_KEY = 'pon.opportunity-create-draft.v1';

/**
 * `/crm/opportunities/new` — the same eight-step capture the Lead create page
 * uses, so a deal raised directly records exactly what a converted lead
 * arrives with. Everything past the deal's own columns (requirement lines,
 * contacts, the first follow-up, attachments) has nowhere to attach until the
 * opportunity has an id, so it is staged in memory here and created straight
 * afterwards through the very services the Opportunity detail tabs use.
 *
 * The simpler `OpportunityFormComponent` stays as the edit form, mirroring how
 * Lead keeps its own inline edit form separate from this wizard.
 */
@Component({
  selector: 'app-opportunity-form-page',
  imports: [FormsModule, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective, CustomerSearchComponent],
  templateUrl: './opportunity-form-page.component.html',
})
export class OpportunityFormPageComponent {
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);

  private readonly opportunityService = inject(OpportunityService);
  private readonly masterService = inject(CrmMasterService);
  private readonly productService = inject(ProductService);
  private readonly productRequirementService = inject(ProductRequirementService);
  private readonly contactService = inject(ContactService);
  private readonly customerService = inject(CustomerService);
  private readonly divisionService = inject(CustomerDivisionService);
  private readonly followUpService = inject(LeadFollowUpService);
  private readonly attachmentService = inject(AttachmentService);
  private readonly userService = inject(TenantUserService);
  private readonly geoService = inject(GeoService);

  protected readonly steps = STEPS;
  protected readonly activeStep = signal<WizardStep>('deal');

  protected readonly stages = signal<CrmMasterRow[]>([]);
  protected readonly sources = signal<CrmMasterRow[]>([]);
  protected readonly industries = signal<CrmMasterRow[]>([]);
  protected readonly temperatures = signal<CrmMasterRow[]>([]);
  protected readonly territories = signal<CrmMasterRow[]>([]);
  /** The currently-selected customer, chosen via the Advanced Customer Search — never a full pre-loaded list, since tenants can have 1,000+ customers. */
  protected readonly selectedCustomer = signal<Customer | null>(null);
  protected readonly divisions = signal<CustomerDivision[]>([]);
  protected readonly productTypes = signal<CrmMasterRow[]>([]);
  protected readonly products = signal<Product[]>([]);
  protected readonly users = signal<TenantUserListItem[]>([]);
  protected readonly countries = signal<Country[]>([]);
  protected readonly states = signal<State[]>([]);
  protected readonly districts = signal<District[]>([]);

  protected readonly followUpTypes = FOLLOWUP_TYPES;
  protected readonly customerCategories = CUSTOMER_CATEGORIES;
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly today = new Date().toISOString().slice(0, 10);

  private static readonly CUSTOMER_CATEGORY_LABELS: Record<CustomerCategory, string> = {
    NEW_CUSTOMER: 'New Customer',
    EX_CUSTOMER: 'Ex-Customer',
    REPEAT_LEAD: 'Repeat Lead',
  };

  protected customerCategoryLabel(value: CustomerCategory): string {
    return OpportunityFormPageComponent.CUSTOMER_CATEGORY_LABELS[value];
  }

  /** Auto (system-numbered, field locked) vs Manual (user types their own, checked live for duplicates) — defaults to Auto. */
  protected readonly numberType = signal<'AUTO' | 'MANUAL'>('AUTO');

  protected setNumberType(type: 'AUTO' | 'MANUAL'): void {
    this.numberType.set(type);
    const control = this.form.get('opportunityNumber');
    if (!control) return;
    if (type === 'AUTO') {
      control.disable();
      control.setValue('');
    } else {
      control.enable();
    }
  }

  protected readonly form = this.fb.group({
    opportunityName: [''],
    // Disabled by default (Number Type starts on Auto) — see `setNumberType()`.
    opportunityNumber: [
      { value: '', disabled: true },
      [],
      [uniqueNumberValidator((v) => this.opportunityService.checkNumber(v), 'Opportunity number')],
    ],
    companyName: [''],
    customerId: [''],
    customerCategory: [''],
    divisionId: [''],
    stageId: [''],
    sourceId: [''],
    industryId: [''],
    temperatureId: [''],
    assignedTo: [''],
    territoryId: [''],
    expectedValue: [0],
    probabilityPercent: [null as number | null],
    expectedClosingDate: [''],
    contactPerson: [''],
    email: [''],
    mobile: [''],
    alternateMobile: [''],
    productInterest: [''],
    remarks: [''],
    qualificationNotes: [''],
    addressLine1: [''],
    city: [''],
    district: [''],
    state: [''],
    country: [''],
    countryId: [''],
    stateId: [''],
    districtId: [''],
    postalCode: [''],
    gstNumber: [''],
    panNumber: [''],
  });

  // ---------- Staged requirement lines ----------
  protected readonly stagedProducts = signal<StagedProduct[]>([]);
  protected newProductTypeId = '';
  protected newProductId = '';
  /** Read-only, auto-populated by `onNewProductSelected()`. */
  protected newSku: string | null = null;
  protected newQuantity: number | null = 1;
  protected newEstimatedUnitPrice: number | null = null;
  protected newDescription = '';

  protected readonly requirementTotal = computed(() =>
    this.stagedProducts().reduce((sum, p) => sum + (p.quantity ?? 0) * (p.estimatedUnitPrice ?? 0), 0),
  );

  // ---------- Staged contacts ----------
  protected readonly commercialContact = signal<StagedContact>({ contactName: '', designation: '', mobile: '', email: '' });
  protected readonly technicalContact = signal<StagedContact>({ contactName: '', designation: '', mobile: '', email: '' });

  // ---------- Staged first follow-up ----------
  protected readonly followUpForm = this.fb.group({
    followUpDate: [''],
    followUpTime: [''],
    followUpType: ['CALL' as FollowUpType],
    assignedTo: [''],
    remarks: [''],
  });

  // ---------- Staged attachments ----------
  protected readonly stagedFiles = signal<File[]>([]);

  /** Summary rail — the same at-a-glance figures the Lead wizard shows. */
  protected readonly weightedPreview = computed(() => {
    const raw = this.form.getRawValue();
    const value = Number(raw.expectedValue) || 0;
    const explicit = raw.probabilityPercent;
    const stage = this.stages().find((s) => s.id === raw.stageId);
    const percent = explicit === null || explicit === undefined ? Number(stage?.probabilityPercent ?? 0) : Number(explicit);
    return ((value * percent) / 100).toFixed(2);
  });

  constructor() {
    this.loadReferenceData();
    this.restoreDraft();
  }

  protected error(name: string): string | null {
    return fieldError(this.form.get(name));
  }
  protected hasError(name: string): boolean {
    return this.error(name) !== null;
  }

  protected goToStep(step: WizardStep): void {
    this.activeStep.set(step);
  }
  protected stepIndex(): number {
    return this.steps.findIndex((s) => s.key === this.activeStep());
  }
  protected nextStep(): void {
    const i = this.stepIndex();
    if (i < this.steps.length - 1) this.activeStep.set(this.steps[i + 1]!.key);
  }
  protected previousStep(): void {
    const i = this.stepIndex();
    if (i > 0) this.activeStep.set(this.steps[i - 1]!.key);
  }

  private loadReferenceData(): void {
    const active = { pageSize: 100, isActive: true, sortBy: 'sortOrder' as const, sortDir: 'asc' as const };

    this.masterService.list('lead-stages', active).subscribe({
      next: (res) => {
        if (!res.success) return;
        this.stages.set(res.data.items);
        const fallback = res.data.items.find((s) => s.isDefault) ?? res.data.items[0];
        if (fallback && !this.form.get('stageId')?.value) this.form.patchValue({ stageId: fallback.id });
      },
      error: () => undefined,
    });

    // Listed one by one rather than in a loop: `list()` is typed to the master
    // union, and a loop would erase that back to `string`.
    this.masterService.list('lead-sources', active).subscribe({
      next: (res) => { if (res.success) this.sources.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('industries', active).subscribe({
      next: (res) => { if (res.success) this.industries.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('lead-temperatures', active).subscribe({
      next: (res) => { if (res.success) this.temperatures.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('territories', active).subscribe({
      next: (res) => { if (res.success) this.territories.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('product-types', active).subscribe({
      next: (res) => { if (res.success) this.productTypes.set(res.data.items); },
      error: () => undefined,
    });

    this.productService.list({ pageSize: 200, isActive: true, crmOnly: true }).subscribe({
      next: (res) => { if (res.success) this.products.set(res.data.items); },
      error: () => undefined,
    });
    this.userService.list({ pageSize: 100, isActive: true }).subscribe({
      next: (res) => { if (res.success) this.users.set(res.data.items); },
      error: () => undefined,
    });
    this.geoService.countries().subscribe({
      next: (res) => { if (res.success) this.countries.set(res.data); },
      error: () => undefined,
    });
  }

  /** Cascading: a division belongs to one customer, so switching customer invalidates it. */
  protected onCustomerChanged(customer: Customer | null): void {
    this.selectedCustomer.set(customer);
    this.form.patchValue({ customerId: customer?.id ?? '', divisionId: '' });
    if (!customer) {
      this.divisions.set([]);
      return;
    }
    this.divisionService.list({ customerId: customer.id, isActive: true, pageSize: 200 }).subscribe({
      next: (res) => { if (res.success) this.divisions.set(res.data.items); },
      error: () => undefined,
    });
  }

  protected onCountryChanged(): void {
    this.form.patchValue({ stateId: '', districtId: '' });
    this.states.set([]);
    this.districts.set([]);
    const countryId = this.form.get('countryId')?.value as string;
    if (!countryId) return;
    this.geoService.states({ countryId, pageSize: 200 }).subscribe({
      next: (res) => { if (res.success) this.states.set(res.data); },
      error: () => undefined,
    });
  }

  protected onStateChanged(): void {
    this.form.patchValue({ districtId: '' });
    this.districts.set([]);
    const stateId = this.form.get('stateId')?.value as string;
    if (!stateId) return;
    this.geoService.districts({ stateId, pageSize: 200 }).subscribe({
      next: (res) => { if (res.success) this.districts.set(res.data); },
      error: () => undefined,
    });
  }

  // ---------- Requirement lines ----------
  protected productName(id: string): string {
    return this.products().find((p) => p.id === id)?.productName ?? '';
  }
  protected productTypeName(id: string): string {
    return this.productTypes().find((t) => t.id === id)?.name ?? '';
  }

  protected addStagedProduct(): void {
    if (!this.newProductId && !this.newProductTypeId) {
      this.toast.error('Pick a product or at least a product type.');
      return;
    }
    this.stagedProducts.update((list) => [
      ...list,
      {
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        productTypeId: this.newProductTypeId,
        productId: this.newProductId,
        sku: this.newSku,
        quantity: this.newQuantity,
        estimatedUnitPrice: this.newEstimatedUnitPrice,
        description: this.newDescription,
      },
    ]);
    this.newProductTypeId = '';
    this.newProductId = '';
    this.newSku = null;
    this.newQuantity = 1;
    this.newEstimatedUnitPrice = null;
    this.newDescription = '';
    this.saveDraft();
  }

  protected removeStagedProduct(line: StagedProduct): void {
    this.stagedProducts.update((list) => list.filter((l) => l.localId !== line.localId));
    this.saveDraft();
  }

  /**
   * In-place `[(ngModel)]` edits mutate the staged object rather than the
   * signal, so nothing downstream re-runs. Re-emitting the array is what keeps
   * `requirementTotal` honest after an inline quantity/price change.
   */
  protected touchStagedProducts(): void {
    this.stagedProducts.update((list) => [...list]);
    this.saveDraft();
  }

  /** Prefills the rate from the product's standard selling price (freely overridable) and auto-populates its SKU / Case Model No. */
  protected onNewProductSelected(): void {
    const product = this.products().find((p) => p.id === this.newProductId);
    this.newSku = product?.sku ?? null;
    if (product && (this.newEstimatedUnitPrice === null || this.newEstimatedUnitPrice === 0)) {
      this.newEstimatedUnitPrice = Number(product.standardSellingPrice);
    }
  }

  // ---------- Attachments ----------
  protected onFilesPicked(input: HTMLInputElement): void {
    const picked = input.files;
    if (!picked) return;
    this.stagedFiles.update((list) => [...list, ...Array.from(picked)]);
    input.value = '';
  }
  protected removeStagedFile(file: File): void {
    this.stagedFiles.update((list) => list.filter((f) => f !== file));
  }
  protected formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  // ---------- Draft ----------
  /** Files can't be serialised, so attachments deliberately never enter the draft. */
  private saveDraft(): void {
    try {
      const draft = {
        form: this.form.getRawValue(),
        followUp: this.followUpForm.getRawValue(),
        stagedProducts: this.stagedProducts(),
        commercialContact: this.commercialContact(),
        technicalContact: this.technicalContact(),
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      /* a full or unavailable localStorage must not block the form */
    }
  }

  private restoreDraft(): void {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const draft = JSON.parse(raw) as {
        form?: Record<string, unknown>;
        followUp?: Record<string, unknown>;
        stagedProducts?: StagedProduct[];
        commercialContact?: StagedContact;
        technicalContact?: StagedContact;
      };
      if (draft.form) this.form.patchValue(draft.form);
      if (draft.followUp) this.followUpForm.patchValue(draft.followUp);
      if (draft.stagedProducts) this.stagedProducts.set(draft.stagedProducts);
      if (draft.commercialContact) this.commercialContact.set(draft.commercialContact);
      if (draft.technicalContact) this.technicalContact.set(draft.technicalContact);
      const draftCustomerId = draft.form?.['customerId'] as string | undefined;
      if (draftCustomerId) {
        this.customerService.get(draftCustomerId).subscribe({
          next: (res) => { if (res.success) this.selectedCustomer.set(res.data); },
          error: () => undefined,
        });
        this.divisionService.list({ customerId: draftCustomerId, isActive: true, pageSize: 200 }).subscribe({
          next: (res) => { if (res.success) this.divisions.set(res.data.items); },
          error: () => undefined,
        });
      }
    } catch {
      /* a corrupt draft should not break the form */
    }
  }

  protected clearDraft(): void {
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* not fatal */ }
  }

  protected saveDraftManually(): void {
    this.saveDraft();
    this.toast.success('Draft saved on this device.');
  }

  protected cancel(): void {
    const hasContent = this.form.get('opportunityName')?.value || this.stagedProducts().length > 0;
    if (!hasContent) {
      void this.router.navigate(['/crm/pipeline']);
      return;
    }
    confirmDialog(this.dialog, {
      title: 'Discard this opportunity?',
      message: 'Anything entered so far will be lost (your draft stays saved locally unless you clear it).',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
      danger: true,
    }).subscribe((confirmed) => {
      if (confirmed) void this.router.navigate(['/crm/pipeline']);
    });
  }

  protected submit(): void {
    if (this.numberType() === 'MANUAL' && !this.form.get('opportunityNumber')?.value?.trim()) {
      this.toast.error('Enter an Opportunity No., or switch to Auto Number.');
      return;
    }
    if (this.form.get('opportunityNumber')?.pending) {
      this.toast.error('Still checking the Opportunity No. — try again in a moment.');
      return;
    }
    if (this.hasError('opportunityNumber')) {
      this.toast.error(this.error('opportunityNumber')!);
      return;
    }

    const raw = this.form.getRawValue();
    const payload: Record<string, unknown> = {
      opportunityName: (raw.opportunityName ?? '').trim(),
      opportunityNumber: this.numberType() === 'MANUAL' ? raw.opportunityNumber?.trim() || undefined : undefined,
      expectedValue: Number(raw.expectedValue) || 0,
      companyName: raw.companyName?.trim() || undefined,
      customerId: raw.customerId || undefined,
      customerCategory: raw.customerCategory || undefined,
      divisionId: raw.divisionId || undefined,
      stageId: raw.stageId || undefined,
      sourceId: raw.sourceId || undefined,
      industryId: raw.industryId || undefined,
      temperatureId: raw.temperatureId || undefined,
      assignedTo: raw.assignedTo || undefined,
      territoryId: raw.territoryId || undefined,
      expectedClosingDate: raw.expectedClosingDate || undefined,
      contactPerson: raw.contactPerson?.trim() || undefined,
      email: raw.email?.trim() || '',
      mobile: raw.mobile?.trim() || undefined,
      alternateMobile: raw.alternateMobile?.trim() || undefined,
      productInterest: raw.productInterest?.trim() || undefined,
      remarks: raw.remarks?.trim() || undefined,
      qualificationNotes: raw.qualificationNotes?.trim() || undefined,
      addressLine1: raw.addressLine1?.trim() || undefined,
      city: raw.city?.trim() || undefined,
      district: raw.district?.trim() || undefined,
      state: raw.state?.trim() || undefined,
      country: raw.country?.trim() || undefined,
      countryId: raw.countryId || undefined,
      stateId: raw.stateId || undefined,
      districtId: raw.districtId || undefined,
      postalCode: raw.postalCode?.trim() || undefined,
      gstNumber: raw.gstNumber?.trim() || undefined,
      panNumber: raw.panNumber?.trim() || undefined,
    };
    if (raw.probabilityPercent !== null && (raw.probabilityPercent as unknown as string) !== '') {
      payload['probabilityPercent'] = Number(raw.probabilityPercent);
    }

    const validation = zodValidate(createOpportunitySchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.jumpToFirstError(validation.fieldErrors);
      return;
    }
    applyZodErrors(this.form, undefined);

    this.formError.set(null);
    this.saving.set(true);
    this.opportunityService.create(validation.data).subscribe({
      next: (res) => {
        if (res.success) {
          this.finishCreatingRelatedRecords(res.data);
        } else {
          this.saving.set(false);
          applyZodErrors(this.form, res.error.fieldErrors);
          if (res.error.fieldErrors) this.jumpToFirstError(res.error.fieldErrors);
          else this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        const info = extractApiError(err);
        applyZodErrors(this.form, info.fieldErrors);
        if (info.fieldErrors) this.jumpToFirstError(info.fieldErrors);
        else this.toast.error(info.message);
      },
    });
  }

  /** A failure on a step the user isn't looking at would otherwise be an invisible dead end. */
  private jumpToFirstError(fieldErrors: Record<string, string[]>): void {
    const allFields = Object.keys(fieldErrors);
    const mapped = allFields.find((key) => key in FIELD_TO_STEP);
    const firstField = mapped ?? allFields[0];
    const message = (firstField && fieldErrors[firstField]?.[0]) || 'Please fix the highlighted fields.';
    this.formError.set(message);
    this.toast.error(message);
    if (firstField && FIELD_TO_STEP[firstField]) this.activeStep.set(FIELD_TO_STEP[firstField]);
    else this.activeStep.set('deal');
  }

  /**
   * The deal exists; everything staged now has something to attach to. Each
   * child is created through the same service its own detail tab uses, and a
   * failure is reported rather than thrown — the deal is already saved, and
   * the user can finish the remainder from its tabs.
   */
  private finishCreatingRelatedRecords(opportunity: Opportunity): void {
    const failures: string[] = [];

    const productTasks = this.stagedProducts().map(
      (line) =>
        new Promise<void>((resolve) => {
          this.productRequirementService
            .createForOpportunity(opportunity.id, {
              productTypeId: line.productTypeId || undefined,
              productId: line.productId || undefined,
              quantity: line.quantity ?? undefined,
              estimatedUnitPrice: line.estimatedUnitPrice ?? undefined,
              description: line.description || undefined,
            })
            .subscribe({
              next: (res) => { if (!res.success) failures.push(`Product: ${res.error.message}`); resolve(); },
              error: (err: unknown) => { failures.push(`Product: ${extractApiError(err).message}`); resolve(); },
            });
        }),
    );

    /*
     * A Contact row must belong to a Customer or a Lead — an Opportunity is
     * neither. So a staged contact is filed against the deal's customer (and
     * division) when there is one; without a customer there is nothing to
     * attach it to, and saying so beats discarding it silently. The deal's own
     * contact-person/email/mobile fields are saved either way.
     */
    const contactTasks: Array<Promise<void>> = [];
    const customerId = opportunity.customerId;
    const stagedContacts: Array<{ contact: StagedContact; role: 'COMMERCIAL' | 'TECHNICAL' }> = [
      { contact: this.commercialContact(), role: 'COMMERCIAL' },
      { contact: this.technicalContact(), role: 'TECHNICAL' },
    ];
    for (const { contact, role } of stagedContacts) {
      if (!contact.contactName.trim()) continue;
      if (!customerId) {
        failures.push(`${role === 'COMMERCIAL' ? 'Commercial' : 'Technical'} contact: needs a customer on the deal — add it from the customer's Divisions tab.`);
        continue;
      }
      contactTasks.push(
        new Promise((resolve) => {
          this.contactService
            .create({
              customerId,
              divisionId: opportunity.divisionId ?? undefined,
              contactName: contact.contactName.trim(),
              designation: contact.designation.trim() || undefined,
              mobile: contact.mobile.trim() || undefined,
              email: contact.email.trim() || undefined,
              contactRole: role,
              isPrimary: false,
              isActive: true,
            })
            .subscribe({
              next: (res) => { if (!res.success) failures.push(`${role} contact: ${res.error.message}`); resolve(); },
              error: (err: unknown) => { failures.push(`${role} contact: ${extractApiError(err).message}`); resolve(); },
            });
        }),
      );
    }

    const followUpTasks: Array<Promise<void>> = [];
    const fu = this.followUpForm.getRawValue();
    if (fu.followUpDate) {
      const body: CreateLeadFollowUpInput = {
        opportunityId: opportunity.id,
        followUpDate: fu.followUpDate,
        followUpTime: fu.followUpTime || undefined,
        followUpType: fu.followUpType ?? 'CALL',
        assignedTo: fu.assignedTo || undefined,
        remarks: fu.remarks?.trim() || undefined,
      };
      followUpTasks.push(
        new Promise((resolve) => {
          this.followUpService.createForOpportunity(opportunity.id, body).subscribe({
            next: (res) => { if (!res.success) failures.push(`Follow-up: ${res.error.message}`); resolve(); },
            error: (err: unknown) => { failures.push(`Follow-up: ${extractApiError(err).message}`); resolve(); },
          });
        }),
      );
    }

    const attachmentTasks = this.stagedFiles().map(
      (file) =>
        new Promise<void>((resolve) => {
          this.attachmentService.upload({ scope: 'COMMON', opportunityId: opportunity.id }, file).subscribe({
            next: (res) => { if (!res.success) failures.push(`Attachment "${file.name}": ${res.error.message}`); resolve(); },
            error: (err: unknown) => { failures.push(`Attachment "${file.name}": ${extractApiError(err).message}`); resolve(); },
          });
        }),
    );

    Promise.all([...productTasks, ...contactTasks, ...followUpTasks, ...attachmentTasks]).then(() => {
      this.saving.set(false);
      this.clearDraft();
      if (failures.length > 0) {
        this.toast.error(`${opportunity.opportunityNumber} created, but ${failures.length} item(s) failed — finish them from its tabs. ${failures[0]}`);
      } else {
        this.toast.success(`${opportunity.opportunityNumber} created.`);
      }
      void this.router.navigate(['/crm/opportunities', opportunity.id]);
    });
  }
}
