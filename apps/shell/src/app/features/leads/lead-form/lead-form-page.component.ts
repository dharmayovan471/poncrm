import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CdkDrag, CdkDragDrop, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { FormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import {
  FOLLOWUP_TYPES,
  CUSTOMER_CATEGORIES,
  createLeadSchema,
  type CreateLeadFollowUpInput,
  type CustomerCategory,
  type FollowUpType,
} from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import type { Country, District, State } from '../../../core/api/geo.service';
import { GeoService } from '../../../core/api/geo.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { uniqueNumberValidator } from '../../../core/validation/unique-number.validator';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { CrmMasterRow } from '../../crm/models/crm-master.models';
import type { Customer, CustomerDivision } from '../../crm/models/customer.models';
import type { Product } from '../../purchase/models/purchase.models';
import { ProductService } from '../../purchase/services/purchase.service';
import { CrmMasterService } from '../../crm/services/crm-master.service';
import { ContactService, CustomerDivisionService, CustomerService } from '../../crm/services/customer.service';
import { AttachmentService } from '../../crm/services/attachment.service';
import type { AnswerValue, ProductQuestion } from '../../crm/models/product-requirement.models';
import { ProductQuestionFieldsComponent } from '../../crm/product-requirements/product-question-fields.component';
import { ProductRequirementService } from '../../crm/services/product-requirement.service';
import type { TenantUserListItem } from '../../settings/models/tenant-user.models';
import { TenantUserService } from '../../settings/services/tenant-user.service';
import type { Lead } from '../models/lead.models';
import { LeadService } from '../services/lead.service';
import { LeadFollowUpService } from '../services/lead-follow-up.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';
import { CustomerSearchComponent } from '../../../shared/components/customer-search/customer-search.component';

const DRAFT_KEY = 'pon.lead-create-draft.v1';

/**
 * One staged Business Requirement line — created for real only once the Lead
 * itself exists. `answers` is captured live against the product type/product's
 * question template as soon as it's selected, and submitted right after this
 * line's `productRequirement` row is created (file-upload questions aren't
 * answerable yet at this stage — there's no requirement id to attach to).
 */
interface StagedProduct {
  localId: string;
  productTypeId: string;
  productId: string;
  /** Read-only, auto-populated from the selected product's own SKU/case-model-number — never set directly by the user. */
  sku: string | null;
  quantity: number | null;
  estimatedUnitPrice: number | null;
  description: string;
  answers: Record<string, AnswerValue>;
  /** FILE_UPLOAD question answers, buffered in memory only — Files can't survive a reload or JSON.stringify, so this is deliberately excluded from the draft (see saveDraft/restoreDraft) and always starts empty. Uploaded for real once this line's productRequirement is actually created (finishCreatingRelatedRecords). */
  pendingFiles: Record<string, File[]>;
}

/** A staged Commercial/Technical contact person. */
interface StagedContact {
  contactName: string;
  designation: string;
  mobile: string;
  email: string;
}

type WizardStep = 'lead' | 'contact' | 'requirement' | 'location' | 'tax' | 'followup' | 'attachments' | 'review';
const STEPS: Array<{ key: WizardStep; label: string }> = [
  { key: 'lead', label: 'Lead Information' },
  { key: 'contact', label: 'Contact Information' },
  { key: 'requirement', label: 'Business Requirement' },
  { key: 'location', label: 'Location' },
  { key: 'tax', label: 'Tax / Business Details' },
  { key: 'followup', label: 'Follow-up' },
  { key: 'attachments', label: 'Attachments' },
  { key: 'review', label: 'Review' },
];

/** Which wizard step renders each Lead form control — so a validation failure always lands on a step where the actual invalid field is visible. */
const FIELD_TO_STEP: Record<string, WizardStep> = {
  leadName: 'lead',
  companyName: 'lead',
  customerId: 'lead',
  divisionId: 'lead',
  leadSourceId: 'lead',
  industryId: 'lead',
  leadTemperatureId: 'lead',
  assignedTo: 'lead',
  expectedClosingDate: 'lead',
  contactPerson: 'contact',
  email: 'contact',
  mobile: 'contact',
  alternateMobile: 'contact',
  remarks: 'requirement',
  addressLine1: 'location',
  city: 'location',
  district: 'location',
  state: 'location',
  country: 'location',
  countryId: 'location',
  stateId: 'location',
  districtId: 'location',
  postalCode: 'location',
  latitude: 'location',
  longitude: 'location',
  gstNumber: 'tax',
  panNumber: 'tax',
};

/**
 * `/leads/new` — a purpose-built multi-section create page, not a reuse of
 * `LeadFormComponent` (which stays as the simpler inline-edit form on Lead
 * Detail's Overview tab). Everything beyond the base Lead fields — CRM
 * Products, Commercial/Technical Contacts, the first Follow-up, Attachments —
 * has nowhere to attach until the Lead itself has an id, so it's staged here
 * in memory and created for real via the exact same services the Lead
 * Detail tabs already use, in one orchestrated sequence right after the
 * base Lead is saved.
 */
@Component({
  selector: 'app-lead-form-page',
  imports: [FormsModule, ReactiveFormsModule, CdkDropList, CdkDrag, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, ProductQuestionFieldsComponent, AutoCapitalizeDirective, CustomerSearchComponent],
  templateUrl: './lead-form-page.component.html',
})
export class LeadFormPageComponent {
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);

  private readonly leadService = inject(LeadService);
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
  protected readonly activeStep = signal<WizardStep>('lead');

  protected readonly leadSources = signal<CrmMasterRow[]>([]);
  protected readonly industries = signal<CrmMasterRow[]>([]);
  protected readonly temperatures = signal<CrmMasterRow[]>([]);
  /** The currently-selected customer, chosen via the Advanced Customer Search — never a full pre-loaded list, since tenants can have 1,000+ customers. */
  protected readonly selectedCustomer = signal<Customer | null>(null);
  /** Divisions for whichever customer is currently selected — empty means "no divisions" (division stays optional) or "no customer picked yet". */
  protected readonly divisions = signal<CustomerDivision[]>([]);
  protected readonly showAddDivision = signal(false);
  protected newDivisionCode = '';
  protected newDivisionName = '';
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

  private static readonly CUSTOMER_CATEGORY_LABELS: Record<CustomerCategory, string> = {
    NEW_CUSTOMER: 'New Customer',
    EX_CUSTOMER: 'Ex-Customer',
    REPEAT_LEAD: 'Repeat Lead',
  };

  /** Accepts a plain string (not narrowed to `CustomerCategory`) since callers include the raw, untyped form-control value. */
  protected customerCategoryLabel(value: string): string {
    return LeadFormPageComponent.CUSTOMER_CATEGORY_LABELS[value as CustomerCategory] ?? value;
  }

  /** Auto (system-numbered, field locked) vs Manual (user types their own, checked live for duplicates) — defaults to Auto. */
  protected readonly numberType = signal<'AUTO' | 'MANUAL'>('AUTO');

  protected setNumberType(type: 'AUTO' | 'MANUAL'): void {
    this.numberType.set(type);
    const control = this.form.get('leadNumber');
    if (!control) return;
    if (type === 'AUTO') {
      control.disable();
      control.setValue('');
    } else {
      control.enable();
    }
  }

  protected readonly form = this.fb.group({
    leadName: [''],
    companyName: [''],
    // Disabled by default (Number Type starts on Auto) — see `setNumberType()`.
    leadNumber: [{ value: '', disabled: true }, [], [uniqueNumberValidator((v) => this.leadService.checkNumber(v), 'Lead number')]],
    /** An existing Customer this lead came in against, and which of its Divisions. Both optional — a brand-new prospect has neither. */
    customerId: [''],
    customerCategory: [''],
    divisionId: [''],
    leadSourceId: [''],
    industryId: [''],
    leadTemperatureId: [''],
    assignedTo: [''],
    contactPerson: [''],
    email: [''],
    mobile: [''],
    alternateMobile: [''],
    remarks: [''],
    addressLine1: [''],
    city: [''],
    district: [''],
    state: [''],
    country: [''],
    countryId: [''],
    stateId: [''],
    districtId: [''],
    postalCode: [''],
    latitude: [null as number | null],
    longitude: [null as number | null],
    gstNumber: [''],
    panNumber: [''],
    expectedClosingDate: [''],
  });

  // ---------- Section 3: staged Business Requirement lines ----------
  protected readonly stagedProducts = signal<StagedProduct[]>([]);
  protected newProductTypeId = '';
  protected newProductId = '';
  protected newQuantity: number | null = 1;
  protected newEstimatedUnitPrice: number | null = null;
  protected newDescription = '';

  /** Keyed by `StagedProduct.localId` — index-keying would desync from `onStagedProductsDrop` reordering. */
  protected readonly stagedQuestions = signal<Record<string, ProductQuestion[]>>({});
  protected readonly stagedQuestionsLoading = signal<Record<string, boolean>>({});
  protected readonly expandedProductLocalId = signal<string | null>(null);

  protected readonly requirementTotal = computed(() =>
    this.stagedProducts().reduce((sum, p) => sum + (p.quantity ?? 0) * (p.estimatedUnitPrice ?? 0), 0),
  );

  /**
   * Quantity/price/description on an already-staged line are edited via
   * `[(ngModel)]="line.quantity"` etc., which mutates that StagedProduct
   * object in place — a signal's `computed()` (requirementTotal above) only
   * re-runs on `.set()`/`.update()` of the signal itself, not on a mutation
   * of an object it happens to hold, so a direct mutation alone leaves the
   * total stuck at its pre-edit value. This re-emits the same array (new
   * reference, same StagedProduct objects) purely to make Angular re-run
   * every computed()/effect that reads stagedProducts() - it must be called
   * after every such in-place edit, not just saveDraft().
   */
  protected touchStagedProducts(): void {
    this.stagedProducts.update((list) => [...list]);
    this.saveDraft();
  }

  // ---------- Section 5: staged Commercial / Technical contacts ----------
  protected readonly commercialContact = signal<StagedContact>({ contactName: '', designation: '', mobile: '', email: '' });
  protected readonly technicalContact = signal<StagedContact>({ contactName: '', designation: '', mobile: '', email: '' });

  // ---------- Section 6: staged first Follow-up ----------
  protected readonly followUpForm = this.fb.group({
    followUpDate: [''],
    followUpTime: [''],
    followUpType: ['CALL' as FollowUpType],
    assignedTo: [''],
    remarks: [''],
  });
  protected readonly today = new Date().toISOString().slice(0, 10);

  // ---------- Section 7: staged attachments ----------
  protected readonly stagedFiles = signal<File[]>([]);

  protected error(name: string): string | null {
    return fieldError(this.form.get(name));
  }
  protected hasError(name: string): boolean {
    return this.error(name) !== null;
  }

  protected selectedProduct(): Product | undefined {
    return this.products().find((p) => p.id === this.newProductId);
  }

  protected priceRange(product: Product | undefined): string | null {
    if (!product?.minimumSellingPrice && !product?.maximumSellingPrice) return null;
    const min = product?.minimumSellingPrice ? `₹${Number(product.minimumSellingPrice).toLocaleString('en-IN')}` : '—';
    const max = product?.maximumSellingPrice ? `₹${Number(product.maximumSellingPrice).toLocaleString('en-IN')}` : '—';
    return `${min} – ${max}`;
  }

  constructor() {
    this.loadMasters();
    this.restoreDraft();
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.saveDraft());
  }

  private loadMasters(): void {
    const active = { pageSize: 200, isActive: true, sortBy: 'sortOrder' as const, sortDir: 'asc' as const };
    this.masterService.list('lead-sources', active).subscribe({ next: (res) => { if (res.success) this.leadSources.set(res.data.items); }, error: () => undefined });
    this.masterService.list('industries', active).subscribe({ next: (res) => { if (res.success) this.industries.set(res.data.items); }, error: () => undefined });
    this.masterService.list('lead-temperatures', active).subscribe({ next: (res) => { if (res.success) this.temperatures.set(res.data.items); }, error: () => undefined });
    this.masterService.list('product-types', active).subscribe({ next: (res) => { if (res.success) this.productTypes.set(res.data.items); }, error: () => undefined });
    this.productService.list({ pageSize: 200, isActive: true, crmOnly: true }).subscribe({ next: (res) => { if (res.success) this.products.set(res.data.items); }, error: () => undefined });
    this.userService.list({ pageSize: 100, isActive: true }).subscribe({ next: (res) => { if (res.success) this.users.set(res.data.items); }, error: () => undefined });
    this.geoService.countries({ pageSize: 300 }).subscribe({ next: (res) => { if (res.success) this.countries.set(res.data); }, error: () => undefined });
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

  // ---------- Wizard navigation ----------
  protected goToStep(step: WizardStep): void {
    this.activeStep.set(step);
  }
  protected stepIndex(): number {
    return this.steps.findIndex((s) => s.key === this.activeStep());
  }
  protected nextStep(): void {
    const i = this.stepIndex();
    if (i < this.steps.length - 1) this.activeStep.set(this.steps[i + 1].key);
  }
  protected previousStep(): void {
    const i = this.stepIndex();
    if (i > 0) this.activeStep.set(this.steps[i - 1].key);
  }

  // ---------- Section 3: Business Requirement ----------
  protected addStagedProduct(): void {
    if (!this.newProductTypeId && !this.newProductId) {
      this.toast.error('Select a product type, a product, or both.');
      return;
    }
    if (this.newDescription.length > 500) {
      this.toast.error('Product description cannot exceed 500 characters.');
      return;
    }
    if (this.newQuantity !== null && this.newQuantity <= 0) {
      this.toast.error('Quantity must be greater than 0.');
      return;
    }
    if (this.newEstimatedUnitPrice !== null && this.newEstimatedUnitPrice < 0) {
      this.toast.error('Price cannot be negative.');
      return;
    }
    const line: StagedProduct = {
      localId: crypto.randomUUID(),
      productTypeId: this.newProductTypeId,
      productId: this.newProductId,
      sku: this.selectedProduct()?.sku ?? null,
      quantity: this.newQuantity,
      estimatedUnitPrice: this.newEstimatedUnitPrice,
      description: this.newDescription.trim(),
      answers: {},
      pendingFiles: {},
    };
    this.stagedProducts.update((list) => [...list, line]);
    this.newProductTypeId = '';
    this.newProductId = '';
    this.newQuantity = 1;
    this.newEstimatedUnitPrice = null;
    this.newDescription = '';
    this.saveDraft();
    // Auto-expand the new line and load its questions immediately — the
    // type/product was just selected, so its questions belong on screen now.
    this.expandedProductLocalId.set(line.localId);
    this.loadStagedQuestions(line);
  }
  protected removeStagedProduct(line: StagedProduct): void {
    this.stagedProducts.update((list) => list.filter((p) => p.localId !== line.localId));
    this.stagedQuestions.update((map) => { const { [line.localId]: _removed, ...rest } = map; return rest; });
    if (this.expandedProductLocalId() === line.localId) this.expandedProductLocalId.set(null);
    this.saveDraft();
  }
  /** Reordering only swaps array positions — every staged value (product, description, price) moves with its own line, nothing is lost. */
  protected onStagedProductsDrop(event: CdkDragDrop<StagedProduct[]>): void {
    const list = [...this.stagedProducts()];
    moveItemInArray(list, event.previousIndex, event.currentIndex);
    this.stagedProducts.set(list);
    this.saveDraft();
  }
  protected toggleExpandedProduct(line: StagedProduct): void {
    const next = this.expandedProductLocalId() === line.localId ? null : line.localId;
    this.expandedProductLocalId.set(next);
    if (next) this.loadStagedQuestions(line);
  }

  /**
   * Fetches (and caches) the questionnaire for a staged line's current
   * product type/product selection — the same tiered resolution the saved
   * Products tab uses, just against a bare id pair instead of a saved
   * requirement. Always prunes `line.answers` down to exactly the freshly
   * resolved question ids: a no-op on the initial load (answers starts
   * empty), and what actually "resets incompatible answers" after a product
   * change below — answers to questions still present survive untouched.
   */
  private loadStagedQuestions(line: StagedProduct): void {
    if (!line.productTypeId && !line.productId) {
      this.stagedQuestions.update((map) => ({ ...map, [line.localId]: [] }));
      line.answers = {};
      return;
    }
    this.stagedQuestionsLoading.update((map) => ({ ...map, [line.localId]: true }));
    this.productRequirementService.previewQuestions({ productTypeId: line.productTypeId || undefined, productId: line.productId || undefined }).subscribe({
      next: (res) => {
        this.stagedQuestionsLoading.update((map) => ({ ...map, [line.localId]: false }));
        if (res.success) {
          this.stagedQuestions.update((map) => ({ ...map, [line.localId]: res.data }));
          const validIds = new Set(res.data.map((q) => q.id));
          line.answers = Object.fromEntries(Object.entries(line.answers).filter(([questionId]) => validIds.has(questionId)));
          this.saveDraft();
        }
      },
      error: () => {
        this.stagedQuestionsLoading.update((map) => ({ ...map, [line.localId]: false }));
      },
    });
  }

  /**
   * Product Type / Product selects on an already-staged line use
   * `[ngModel]`/`(ngModelChange)` instead of `[(ngModel)]` specifically so
   * this handler runs BEFORE `line` is mutated — it needs the old value to
   * detect a real change and to know whether existing answers are at risk,
   * so it can warn before switching rather than after.
   */
  protected onStagedProductTypeChanged(line: StagedProduct, newProductTypeId: string): void {
    this.changeStagedSelection(line, newProductTypeId, line.productId);
  }
  protected onStagedProductChanged(line: StagedProduct, newProductId: string): void {
    this.changeStagedSelection(line, line.productTypeId, newProductId);
  }
  private changeStagedSelection(line: StagedProduct, newProductTypeId: string, newProductId: string): void {
    if (newProductTypeId === line.productTypeId && newProductId === line.productId) return;
    const hasAnswers = Object.values(line.answers).some((v) => !this.isAnswerEmpty(v));
    const apply = () => {
      line.productTypeId = newProductTypeId;
      line.productId = newProductId;
      line.sku = this.products().find((p) => p.id === newProductId)?.sku ?? null;
      this.loadStagedQuestions(line);
      this.saveDraft();
    };
    if (hasAnswers) {
      confirmDialog(this.dialog, {
        title: 'Change product?',
        message: 'Changing the product will reset answers to product-specific questions below. Continue?',
        confirmLabel: 'Change Product',
        cancelLabel: 'Cancel',
        danger: true,
      }).subscribe((confirmed) => {
        if (confirmed) apply();
      });
    } else {
      apply();
    }
  }
  protected productName(id: string): string {
    return this.products().find((p) => p.id === id)?.productName ?? '';
  }
  protected productTypeName(id: string): string {
    return this.productTypes().find((t) => t.id === id)?.name ?? '';
  }
  protected lineValue(line: StagedProduct): number {
    return (line.quantity ?? 0) * (line.estimatedUnitPrice ?? 0);
  }

  private isAnswerEmpty(value: AnswerValue | undefined): boolean {
    return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
  }

  /**
   * Every required question across every staged product line still missing
   * an answer, or `null` once they're all answered. FILE_UPLOAD questions
   * are checked against `line.pendingFiles` (buffered locally — actually
   * uploaded once this line's productRequirement exists, see
   * finishCreatingRelatedRecords) rather than `line.answers`.
   */
  private findMissingRequiredAnswer(): { line: StagedProduct; question: ProductQuestion } | null {
    const questionsByLine = this.stagedQuestions();
    for (const line of this.stagedProducts()) {
      const questions = questionsByLine[line.localId] ?? [];
      for (const question of questions) {
        if (!question.isRequired) continue;
        if (question.questionType === 'FILE_UPLOAD') {
          if ((line.pendingFiles[question.id]?.length ?? 0) === 0) return { line, question };
          continue;
        }
        if (this.isAnswerEmpty(line.answers[question.id])) return { line, question };
      }
    }
    return null;
  }

  // ---------- Section 5: contacts ----------
  protected updateCommercialContact(patch: Partial<StagedContact>): void {
    this.commercialContact.update((c) => ({ ...c, ...patch }));
  }
  protected updateTechnicalContact(patch: Partial<StagedContact>): void {
    this.technicalContact.update((c) => ({ ...c, ...patch }));
  }

  // ---------- Section 7: attachments ----------
  protected readonly isDraggingFiles = signal(false);
  private dragCounter = 0;

  protected onFilesSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.stageFiles(input.files);
    input.value = '';
  }
  /** `dragenter`/`dragleave` fire on every child element too, so a counter (not the raw enter/leave pair) is what actually tracks "still somewhere inside the drop zone" — otherwise moving the pointer over the icon or text inside the zone flickers the highlight off. */
  protected onDragEnter(event: DragEvent): void {
    event.preventDefault();
    this.dragCounter++;
    this.isDraggingFiles.set(true);
  }
  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
  }
  protected onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.dragCounter = Math.max(0, this.dragCounter - 1);
    if (this.dragCounter === 0) this.isDraggingFiles.set(false);
  }
  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragCounter = 0;
    this.isDraggingFiles.set(false);
    this.stageFiles(event.dataTransfer?.files ?? null);
  }
  private stageFiles(fileList: FileList | null): void {
    const files = Array.from(fileList ?? []);
    if (files.length === 0) return;
    this.stagedFiles.update((list) => [...list, ...files]);
  }
  protected removeStagedFile(index: number): void {
    this.stagedFiles.update((list) => list.filter((_, i) => i !== index));
  }
  protected fileSizeLabel(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  // ---------- Location ----------
  protected mapSearchUrl(): string | null {
    const raw = this.form.getRawValue();
    if (raw.latitude != null && raw.longitude != null) {
      return `https://www.google.com/maps/search/?api=1&query=${raw.latitude},${raw.longitude}`;
    }
    const stateName = raw.state?.trim() || this.states().find((s) => s.id === raw.stateId)?.name;
    const countryName = raw.country?.trim() || this.countries().find((c) => c.id === raw.countryId)?.name;
    const parts = [raw.addressLine1, raw.city, stateName, countryName].filter((p) => p?.trim());
    if (parts.length === 0) return null;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.join(', '))}`;
  }

  // ---------- Draft auto-save (browser-local; attachments are not persisted — Files can't survive a reload) ----------
  protected saveDraft(): void {
    try {
      const draft = {
        form: this.form.getRawValue(),
        followUpForm: this.followUpForm.getRawValue(),
        // pendingFiles (raw File objects) can't survive JSON.stringify —
        // deliberately stripped, same policy as Section 7's stagedFiles.
        stagedProducts: this.stagedProducts().map(({ pendingFiles: _pendingFiles, ...rest }) => rest),
        commercialContact: this.commercialContact(),
        technicalContact: this.technicalContact(),
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Draft autosave is a convenience — a full/unavailable localStorage should never block the page.
    }
  }
  private restoreDraft(): void {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const draft = JSON.parse(raw);
      this.form.patchValue(draft.form ?? {});
      this.followUpForm.patchValue(draft.followUpForm ?? {});
      // Backfill localId/answers/pendingFiles for drafts saved before those fields existed.
      const restoredProducts = ((draft.stagedProducts ?? []) as Partial<StagedProduct>[]).map((p) => ({
        localId: p.localId ?? crypto.randomUUID(),
        productTypeId: p.productTypeId ?? '',
        productId: p.productId ?? '',
        sku: p.sku ?? null,
        quantity: p.quantity ?? null,
        estimatedUnitPrice: p.estimatedUnitPrice ?? null,
        description: p.description ?? '',
        answers: p.answers ?? {},
        pendingFiles: {},
      }));
      this.stagedProducts.set(restoredProducts);
      for (const line of restoredProducts) {
        if (line.productTypeId || line.productId) this.loadStagedQuestions(line);
      }
      if (draft.commercialContact) this.commercialContact.set(draft.commercialContact);
      if (draft.technicalContact) this.technicalContact.set(draft.technicalContact);
      const customerId = draft.form?.customerId as string | undefined;
      if (customerId) {
        this.customerService.get(customerId).subscribe({
          next: (res) => { if (res.success) this.selectedCustomer.set(res.data); },
          error: () => undefined,
        });
        this.divisionService.list({ customerId, isActive: true, pageSize: 200 }).subscribe({
          next: (res) => { if (res.success) this.divisions.set(res.data.items); },
          error: () => undefined,
        });
      }
      const countryId = draft.form?.countryId as string | undefined;
      const stateId = draft.form?.stateId as string | undefined;
      if (countryId) {
        this.geoService.states({ countryId, pageSize: 300 }).subscribe({ next: (res) => { if (res.success) this.states.set(res.data); }, error: () => undefined });
      }
      if (stateId) {
        this.geoService.districts({ stateId, isActive: true, pageSize: 300 }).subscribe({ next: (res) => { if (res.success) this.districts.set(res.data); }, error: () => undefined });
      }
      this.toast.success('Draft restored from your last unsaved session.');
    } catch {
      // A corrupt draft should never block the page — start fresh.
    }
  }
  private clearDraft(): void {
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* not fatal */ }
  }
  /** The wizard already autosaves silently on every change — this button just gives that an explicit, confirmed moment, rather than creating a real (incomplete) Lead early. */
  protected saveDraftManually(): void {
    this.saveDraft();
    this.toast.success('Draft saved on this device.');
  }

  // ---------- Save ----------
  protected submit(): void {
    this.runSubmit(false);
  }
  protected submitAndNew(): void {
    this.runSubmit(true);
  }

  protected cancel(): void {
    const hasContent = this.form.get('leadName')?.value || this.stagedProducts().length > 0;
    if (!hasContent) {
      void this.router.navigate(['/leads']);
      return;
    }
    confirmDialog(this.dialog, {
      title: 'Discard this lead?',
      message: 'Anything entered so far will be lost (your draft stays saved locally unless you clear it).',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
      danger: true,
    }).subscribe((confirmed) => {
      if (confirmed) void this.router.navigate(['/leads']);
    });
  }

  private runSubmit(resetAfter: boolean): void {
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
    const payload = {
      leadName: (raw.leadName ?? '').trim(),
      leadNumber: this.numberType() === 'MANUAL' ? raw.leadNumber?.trim() || undefined : undefined,
      companyName: raw.companyName?.trim() || undefined,
      customerId: raw.customerId || undefined,
      customerCategory: (raw.customerCategory || '') as CustomerCategory,
      divisionId: raw.divisionId || undefined,
      contactPerson: raw.contactPerson?.trim() || undefined,
      email: raw.email?.trim() || '',
      mobile: raw.mobile?.trim() || undefined,
      alternateMobile: raw.alternateMobile?.trim() || undefined,
      leadSourceId: raw.leadSourceId || undefined,
      leadTemperatureId: raw.leadTemperatureId || undefined,
      industryId: raw.industryId || undefined,
      assignedTo: raw.assignedTo || undefined,
      expectedClosingDate: raw.expectedClosingDate || undefined,
      addressLine1: raw.addressLine1?.trim() || undefined,
      city: raw.city?.trim() || undefined,
      district: raw.district?.trim() || undefined,
      state: raw.state?.trim() || undefined,
      country: raw.country?.trim() || undefined,
      countryId: raw.countryId || undefined,
      stateId: raw.stateId || undefined,
      districtId: raw.districtId || undefined,
      postalCode: raw.postalCode?.trim() || undefined,
      latitude: raw.latitude ?? undefined,
      longitude: raw.longitude ?? undefined,
      gstNumber: raw.gstNumber?.trim() || undefined,
      panNumber: raw.panNumber?.trim() || undefined,
      remarks: raw.remarks?.trim() || undefined,
    };

    const validation = zodValidate(createLeadSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.jumpToFirstError(validation.fieldErrors);
      return;
    }
    applyZodErrors(this.form, undefined);

    const missingRequired = this.findMissingRequiredAnswer();
    if (missingRequired) {
      this.activeStep.set('requirement');
      this.expandedProductLocalId.set(missingRequired.line.localId);
      this.toast.error(`"${missingRequired.question.question}" is required for ${missingRequired.line.productId ? this.productName(missingRequired.line.productId) : this.productTypeName(missingRequired.line.productTypeId)}.`);
      return;
    }
    this.formError.set(null);
    this.saving.set(true);

    this.leadService.create(validation.data).subscribe({
      next: (res) => {
        if (res.success) {
          this.finishCreatingRelatedRecords(res.data, resetAfter);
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

  /**
   * The wizard shows one section at a time, so a validation failure on a
   * field the user isn't currently looking at used to land them back on
   * Section 1 with nothing visibly wrong — "Please fix the highlighted
   * fields" with no highlighted field in sight, since that field's own
   * `<p class="form-error-text">` never rendered. This resolves the real
   * step, switches to it, and focuses/scrolls to the actual offending
   * control so the error is never just a generic dead end.
   */
  private jumpToFirstError(fieldErrors: Record<string, string[]>): void {
    const allFields = Object.keys(fieldErrors);
    const mappedField = allFields.find((key) => key in FIELD_TO_STEP);
    const firstField = mappedField ?? allFields[0];
    const specificMessage = firstField && fieldErrors[firstField]?.[0];
    const message = specificMessage || 'Please fix the highlighted fields.';
    this.formError.set(message);
    this.toast.error(message);

    // Even a field this wizard has no explicit step mapping for still gets a
    // real place to land — Lead Information, the first step — rather than a
    // message with nothing on screen to point at (the false-dead-end this
    // was rewritten to stop doing).
    this.activeStep.set((mappedField && FIELD_TO_STEP[mappedField]) || 'lead');
    if (firstField) {
      setTimeout(() => {
        const el = document.getElementById(firstField);
        el?.focus();
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
  }

  /**
   * The Lead now has an id — attach everything staged in the wizard via the
   * exact same services the Lead Detail tabs use. Nothing here rolls the
   * Lead back on failure (no part of this app does cross-entity transactions
   * today); a failed step is reported and the user still lands on the new
   * Lead, able to finish via its existing tabs.
   */
  private finishCreatingRelatedRecords(lead: Lead, resetAfter: boolean): void {
    const failures: string[] = [];

    const productTasks = this.stagedProducts().map(
      (line) =>
        new Promise<void>((resolve) => {
          this.productRequirementService
            .createForLead(lead.id, {
              productTypeId: line.productTypeId || undefined,
              productId: line.productId || undefined,
              quantity: line.quantity ?? undefined,
              estimatedUnitPrice: line.estimatedUnitPrice ?? undefined,
              description: line.description || undefined,
            })
            .subscribe({
              next: (res) => {
                if (!res.success) {
                  failures.push(`Product: ${res.error.message}`);
                  resolve();
                  return;
                }
                const requirementId = res.data.id;
                const valueAnswers = Object.entries(line.answers)
                  .filter(([, value]) => !this.isAnswerEmpty(value))
                  .map(([questionId, value]) => ({ questionId, value }));
                // FILE_UPLOAD questions have no value column — a placeholder
                // answer row (value: null) is what an uploaded file attaches
                // to, matching the existing pattern already used once a
                // requirement is opened for editing (loadLine's
                // missingFileQuestions backfill).
                const fileQuestionIds = Object.entries(line.pendingFiles)
                  .filter(([, files]) => files.length > 0)
                  .map(([questionId]) => questionId);
                const fileAnswers = fileQuestionIds.map((questionId) => ({ questionId, value: null }));
                const allAnswers = [...valueAnswers, ...fileAnswers];

                if (allAnswers.length === 0) {
                  resolve();
                  return;
                }
                this.productRequirementService.saveAnswers(requirementId, allAnswers).subscribe({
                  next: (answerRes) => {
                    if (!answerRes.success) {
                      failures.push(`Product answers: ${answerRes.error.message}`);
                      resolve();
                      return;
                    }
                    if (fileQuestionIds.length === 0) {
                      resolve();
                      return;
                    }
                    const answerIdByQuestion = new Map(answerRes.data.map((a) => [a.questionId, a.id]));
                    const uploads = fileQuestionIds.flatMap((questionId) => {
                      const answerId = answerIdByQuestion.get(questionId);
                      const files = line.pendingFiles[questionId] ?? [];
                      if (!answerId) return [];
                      return files.map(
                        (file) =>
                          new Promise<void>((resolveUpload) => {
                            this.attachmentService.upload({ scope: 'QUESTION_ANSWER', productRequirementId: requirementId, answerId }, file).subscribe({
                              next: (uploadRes) => {
                                if (!uploadRes.success) failures.push(`File "${file.name}": ${uploadRes.error.message}`);
                                resolveUpload();
                              },
                              error: (err: unknown) => {
                                failures.push(`File "${file.name}": ${extractApiError(err).message}`);
                                resolveUpload();
                              },
                            });
                          }),
                      );
                    });
                    Promise.all(uploads).then(() => resolve());
                  },
                  error: (err: unknown) => { failures.push(`Product answers: ${extractApiError(err).message}`); resolve(); },
                });
              },
              error: (err: unknown) => { failures.push(`Product: ${extractApiError(err).message}`); resolve(); },
            });
        }),
    );

    const contactTasks: Array<Promise<void>> = [];
    const commercial = this.commercialContact();
    if (commercial.contactName.trim()) {
      contactTasks.push(
        new Promise((resolve) => {
          this.contactService
            .create({
              leadId: lead.id,
              contactName: commercial.contactName.trim(),
              designation: commercial.designation.trim() || undefined,
              mobile: commercial.mobile.trim() || undefined,
              email: commercial.email.trim() || undefined,
              contactRole: 'COMMERCIAL',
              isPrimary: false,
              isActive: true,
            })
            .subscribe({
              next: (res) => { if (!res.success) failures.push(`Commercial contact: ${res.error.message}`); resolve(); },
              error: (err: unknown) => { failures.push(`Commercial contact: ${extractApiError(err).message}`); resolve(); },
            });
        }),
      );
    }
    const technical = this.technicalContact();
    if (technical.contactName.trim()) {
      contactTasks.push(
        new Promise((resolve) => {
          this.contactService
            .create({
              leadId: lead.id,
              contactName: technical.contactName.trim(),
              designation: technical.designation.trim() || undefined,
              mobile: technical.mobile.trim() || undefined,
              email: technical.email.trim() || undefined,
              contactRole: 'TECHNICAL',
              isPrimary: false,
              isActive: true,
            })
            .subscribe({
              next: (res) => { if (!res.success) failures.push(`Technical contact: ${res.error.message}`); resolve(); },
              error: (err: unknown) => { failures.push(`Technical contact: ${extractApiError(err).message}`); resolve(); },
            });
        }),
      );
    }

    const followUpTasks: Array<Promise<void>> = [];
    const fu = this.followUpForm.getRawValue();
    if (fu.followUpDate) {
      const body: CreateLeadFollowUpInput = {
        leadId: lead.id,
        followUpDate: fu.followUpDate,
        followUpTime: fu.followUpTime || undefined,
        followUpType: fu.followUpType ?? 'CALL',
        assignedTo: fu.assignedTo || undefined,
        remarks: fu.remarks?.trim() || undefined,
      };
      followUpTasks.push(
        new Promise((resolve) => {
          this.followUpService.createForLead(lead.id, body).subscribe({
            next: (res) => { if (!res.success) failures.push(`Follow-up: ${res.error.message}`); resolve(); },
            error: (err: unknown) => { failures.push(`Follow-up: ${extractApiError(err).message}`); resolve(); },
          });
        }),
      );
    }

    const attachmentTasks = this.stagedFiles().map(
      (file) =>
        new Promise<void>((resolve) => {
          this.attachmentService.upload({ scope: 'COMMON', leadId: lead.id }, file).subscribe({
            next: (res) => { if (!res.success) failures.push(`Attachment "${file.name}": ${res.error.message}`); resolve(); },
            error: (err: unknown) => { failures.push(`Attachment "${file.name}": ${extractApiError(err).message}`); resolve(); },
          });
        }),
    );

    Promise.all([...productTasks, ...contactTasks, ...followUpTasks, ...attachmentTasks]).then(() => {
      this.saving.set(false);
      this.clearDraft();
      if (failures.length > 0) {
        this.toast.error(`Lead created, but ${failures.length} item(s) failed — finish them from the Lead's tabs. ${failures[0]}`);
      } else {
        this.toast.success('Lead created.');
      }

      if (resetAfter) {
        this.resetWizard();
      } else {
        void this.router.navigate(['/leads', lead.id]);
      }
    });
  }

  private resetWizard(): void {
    this.form.reset({});
    this.followUpForm.reset({ followUpType: 'CALL' });
    this.states.set([]);
    this.districts.set([]);
    this.divisions.set([]);
    this.showAddDivision.set(false);
    this.stagedProducts.set([]);
    this.newProductTypeId = '';
    this.newProductId = '';
    this.newQuantity = 1;
    this.newEstimatedUnitPrice = null;
    this.newDescription = '';
    this.commercialContact.set({ contactName: '', designation: '', mobile: '', email: '' });
    this.technicalContact.set({ contactName: '', designation: '', mobile: '', email: '' });
    this.stagedFiles.set([]);
    this.activeStep.set('lead');
    this.toast.success('Ready for the next lead.');
  }
}
