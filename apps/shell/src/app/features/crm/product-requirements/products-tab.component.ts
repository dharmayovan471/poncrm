import { Component, Input, OnChanges, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { FEASIBILITY_STATUSES, PERMISSIONS, type FeasibilityStatus, type PermissionCode } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { FileUploadComponent } from '../../../shared/components/file-upload/file-upload.component';
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import type { CrmMasterRow } from '../models/crm-master.models';
import { CrmMasterService } from '../services/crm-master.service';
import type { LookupRow, Product } from '../../purchase/models/purchase.models';
import { LookupService, ProductService } from '../../purchase/services/purchase.service';
import type { AnswerValue, ProductQuestion, ProductRequirement, ProductRequirementAnswer } from '../models/product-requirement.models';
import type { AttachmentParent } from '../services/attachment.service';
import { ProductRequirementService } from '../services/product-requirement.service';
import { ProductQuestionFieldsComponent } from './product-question-fields.component';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

/** Products & Attachments tab, shared by Lead Detail and Opportunity Detail — pass exactly one of `leadId` / `opportunityId`. */
@Component({
  selector: 'app-products-tab',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, FileUploadComponent, StatusChipComponent, ProductQuestionFieldsComponent, AutoCapitalizeDirective],
  templateUrl: './products-tab.component.html',
})
export class ProductsTabComponent implements OnChanges {
  @Input() leadId?: string;
  @Input() opportunityId?: string;

  private readonly requirementService = inject(ProductRequirementService);
  private readonly productService = inject(ProductService);
  private readonly lookupService = inject(LookupService);
  private readonly crmMasterService = inject(CrmMasterService);
  private readonly permissions = inject(PermissionService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  /** Prefers the specific per-field reason (e.g. "Quantity must be greater than 0.") over the generic "Validation failed" — this tab's inline mini-forms have no per-field error UI, so the toast is the only place the user sees why. */
  private firstErrorMessage(error: { message: string; fieldErrors?: Record<string, string[]> }): string {
    return Object.values(error.fieldErrors ?? {})[0]?.[0] ?? error.message;
  }

  protected readonly feasibilityStatuses = FEASIBILITY_STATUSES;
  protected readonly loading = signal(false);
  protected readonly requirements = signal<ProductRequirement[]>([]);
  protected readonly products = signal<Product[]>([]);
  protected readonly uoms = signal<LookupRow[]>([]);
  protected readonly productTypes = signal<CrmMasterRow[]>([]);

  protected readonly showAddForm = signal(false);
  protected readonly saving = signal(false);
  protected newProductTypeId = '';
  protected newProductId = '';
  protected newQuantity: number | null = null;
  protected newUomId = '';
  protected newDescription = '';
  protected newRequirementDate = '';
  protected newRemarks = '';

  protected readonly expandedId = signal<string | null>(null);
  protected readonly lineQuestions = signal<ProductQuestion[]>([]);
  protected readonly lineAnswers = signal<ProductRequirementAnswer[]>([]);
  protected readonly loadingLine = signal(false);
  protected readonly savingAnswers = signal(false);
  protected readonly savingFeasibility = signal(false);
  protected readonly addingProductTo = signal<string | null>(null);
  protected addProductId = '';
  protected answerDrafts: Record<string, AnswerValue> = {};
  protected feasibilityDraft: FeasibilityStatus = 'NOT_STARTED';
  protected feasibilityNotesDraft = '';

  /** Which requirement's core fields (product/qty/price/etc.) are being edited — null means none. */
  protected readonly editingCoreId = signal<string | null>(null);
  protected readonly savingCore = signal(false);
  protected editProductTypeId = '';
  protected editProductId = '';
  protected editQuantity: number | null = null;
  protected editEstimatedUnitPrice: number | null = null;
  protected editUomId = '';
  protected editDescription = '';
  protected editRequirementDate = '';
  protected editRemarks = '';

  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }

  ngOnChanges(): void {
    if (this.leadId || this.opportunityId) this.load();
  }

  constructor() {
    if (this.can(PERMISSIONS.PRODUCT_REQUIREMENT_MANAGE)) {
      this.productService.list({ pageSize: 200, isActive: true, crmOnly: true }).subscribe({
        next: (res) => { if (res.success) this.products.set(res.data.items); },
        error: () => undefined,
      });
      this.lookupService.list('uoms', { pageSize: 100 }).subscribe({
        next: (res) => { if (res.success) this.uoms.set(res.data.items); },
        error: () => undefined,
      });
      this.crmMasterService.list('product-types', { pageSize: 100, isActive: true }).subscribe({
        next: (res) => { if (res.success) this.productTypes.set(res.data.items); },
        error: () => undefined,
      });
    }
  }

  protected commonAttachmentParent() {
    return this.leadId
      ? { scope: 'COMMON' as const, leadId: this.leadId }
      : { scope: 'COMMON' as const, opportunityId: this.opportunityId };
  }

  protected productAttachmentParent(requirementId: string) {
    return { scope: 'PRODUCT' as const, productRequirementId: requirementId };
  }

  protected productLabel(r: ProductRequirement): string {
    if (r.productName) return r.productCode ? `${r.productName} (${r.productCode})` : r.productName;
    return r.productTypeName ? `${r.productTypeName} (type)` : 'Unknown';
  }

  /** Looks up a product's own SKU / Case Model No. — used to auto-populate the read-only field while the add/edit forms are open, before the row is reloaded from the server. */
  protected productSku(productId: string): string | null {
    return this.products().find((p) => p.id === productId)?.sku ?? null;
  }

  /** Recomputed live from `r` every time it renders — refreshing `r` (e.g. after an edit save) recalculates this immediately, with no separate stored total to drift out of sync. */
  protected lineValue(r: ProductRequirement): number | null {
    const qty = r.quantity ? Number(r.quantity) : null;
    const price = r.estimatedUnitPrice ? Number(r.estimatedUnitPrice) : null;
    if (!qty || !price) return null;
    return qty * price;
  }

  protected typeLabel(value: string): string {
    return value.replace(/_/g, ' ');
  }

  private load(): void {
    this.loading.set(true);
    const req$ = this.leadId ? this.requirementService.listForLead(this.leadId) : this.requirementService.listForOpportunity(this.opportunityId!);
    req$.subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.requirements.set(res.data);
      },
      error: () => this.loading.set(false),
    });
  }

  protected toggleAddForm(): void {
    this.showAddForm.update((v) => !v);
  }

  protected addProduct(): void {
    if (!this.newProductTypeId && !this.newProductId) {
      this.toast.error('Select a product type, a product, or both.');
      return;
    }
    const body = {
      productTypeId: this.newProductTypeId || undefined,
      productId: this.newProductId || undefined,
      quantity: this.newQuantity ?? undefined,
      uomId: this.newUomId || undefined,
      description: this.newDescription || undefined,
      requirementDate: this.newRequirementDate || undefined,
      remarks: this.newRemarks || undefined,
    };
    this.saving.set(true);
    const create$ = this.leadId ? this.requirementService.createForLead(this.leadId, body) : this.requirementService.createForOpportunity(this.opportunityId!, body);
    create$.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success('Product requirement added.');
          this.showAddForm.set(false);
          this.newProductTypeId = '';
          this.newProductId = '';
          this.newQuantity = null;
          this.newUomId = '';
          this.newDescription = '';
          this.newRequirementDate = '';
          this.newRemarks = '';
          this.load();
          // Auto-expand the new line and load its questions immediately —
          // otherwise a type/product was just selected but nothing about it
          // (least of all its configured questions) is visible without an
          // extra manual click.
          this.expandedId.set(res.data.id);
          this.feasibilityDraft = res.data.feasibilityStatus;
          this.feasibilityNotesDraft = res.data.feasibilityNotes ?? '';
          this.addingProductTo.set(null);
          this.addProductId = '';
          this.loadLine(res.data);
        } else {
          this.toast.error(this.firstErrorMessage(res.error));
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.toast.error(this.firstErrorMessage(extractApiError(err)));
      },
    });
  }

  protected removeProduct(r: ProductRequirement): void {
    this.requirementService.delete(r.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.toast.success('Removed.');
          if (this.expandedId() === r.id) this.expandedId.set(null);
          this.load();
        } else {
          this.toast.error(this.firstErrorMessage(res.error));
        }
      },
      error: (err: unknown) => this.toast.error(this.firstErrorMessage(extractApiError(err))),
    });
  }

  protected toggleExpand(r: ProductRequirement): void {
    if (this.expandedId() === r.id) {
      this.expandedId.set(null);
      return;
    }
    this.expandedId.set(r.id);
    this.feasibilityDraft = r.feasibilityStatus;
    this.feasibilityNotesDraft = r.feasibilityNotes ?? '';
    this.addingProductTo.set(null);
    this.addProductId = '';
    this.loadLine(r);
  }

  /** True once a Product is attached — the "Add product" action on a type-only line no longer applies. */
  protected hasProduct(r: ProductRequirement): boolean {
    return !!r.productId;
  }

  protected startAddProduct(r: ProductRequirement): void {
    this.addingProductTo.set(r.id);
    this.addProductId = '';
  }

  protected cancelAddProduct(): void {
    this.addingProductTo.set(null);
  }

  protected confirmAddProduct(r: ProductRequirement): void {
    if (!this.addProductId) {
      this.toast.error('Select a product.');
      return;
    }
    this.requirementService.update(r.id, { productId: this.addProductId }).subscribe({
      next: (res) => {
        if (res.success) {
          this.toast.success('Product attached — its questions now appear alongside the ones already answered.');
          this.addingProductTo.set(null);
          this.load();
          this.loadLine(res.data);
        } else {
          this.toast.error(this.firstErrorMessage(res.error));
        }
      },
      error: (err: unknown) => this.toast.error(this.firstErrorMessage(extractApiError(err))),
    });
  }

  protected startEditCore(r: ProductRequirement, event?: Event): void {
    event?.stopPropagation();
    this.editProductTypeId = r.productTypeId ?? '';
    this.editProductId = r.productId ?? '';
    this.editQuantity = r.quantity ? Number(r.quantity) : null;
    this.editEstimatedUnitPrice = r.estimatedUnitPrice ? Number(r.estimatedUnitPrice) : null;
    this.editUomId = r.uomId ?? '';
    this.editDescription = r.description ?? '';
    this.editRequirementDate = r.requirementDate ?? '';
    this.editRemarks = r.remarks ?? '';
    this.editingCoreId.set(r.id);
    // Editing needs the current line (questions/answers) loaded regardless of
    // whether the row happened to be expanded already.
    if (this.expandedId() !== r.id) {
      this.expandedId.set(r.id);
      this.loadLine(r);
    }
  }

  /** Reverts to the values `r` was last loaded with — no API call, and every other block is untouched since this only clears this line's own draft/edit-mode state. */
  protected cancelEditCore(): void {
    this.editingCoreId.set(null);
  }

  protected saveEditCore(r: ProductRequirement): void {
    const productChanged = (this.editProductTypeId || '') !== (r.productTypeId ?? '') || (this.editProductId || '') !== (r.productId ?? '');
    const hasExistingAnswers = this.lineAnswers().length > 0;

    const apply = () => {
      const body = {
        productTypeId: this.editProductTypeId || undefined,
        productId: this.editProductId || undefined,
        quantity: this.editQuantity ?? undefined,
        estimatedUnitPrice: this.editEstimatedUnitPrice ?? undefined,
        uomId: this.editUomId || undefined,
        description: this.editDescription || undefined,
        requirementDate: this.editRequirementDate || undefined,
        remarks: this.editRemarks || undefined,
      };
      this.savingCore.set(true);
      this.requirementService.update(r.id, body).subscribe({
        next: (res) => {
          this.savingCore.set(false);
          if (res.success) {
            this.toast.success('Product requirement updated.');
            this.editingCoreId.set(null);
            this.load();
            // Re-fetch questions/answers for the (possibly new) product/type —
            // this is what actually "clears" answers to now-irrelevant
            // questions: they simply aren't part of the freshly-resolved
            // questionnaire any more, so they stop being loaded/displayed.
            // Answers to questions still present in the new set are unaffected.
            this.loadLine(res.data);
          } else {
            this.toast.error(this.firstErrorMessage(res.error));
          }
        },
        error: (err: unknown) => {
          this.savingCore.set(false);
          this.toast.error(this.firstErrorMessage(extractApiError(err)));
        },
      });
    };

    if (productChanged && hasExistingAnswers) {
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

  private loadLine(r: ProductRequirement): void {
    this.loadingLine.set(true);
    this.requirementService.listQuestions(r.id).subscribe({
      next: (qRes) => {
        if (!qRes.success) { this.loadingLine.set(false); return; }
        this.lineQuestions.set(qRes.data.filter((q) => q.isActive));

        this.requirementService.listAnswers(r.id).subscribe({
          next: (aRes) => {
            this.loadingLine.set(false);
            if (!aRes.success) return;
            this.lineAnswers.set(aRes.data);
            this.answerDrafts = {};
            const questionById = new Map(this.lineQuestions().map((q) => [q.id, q]));
            for (const answer of aRes.data) {
              const type = questionById.get(answer.questionId)?.questionType;
              if (type === 'YES_NO') this.answerDrafts[answer.questionId] = answer.valueText === 'YES';
              else if (type === 'NUMBER' || type === 'DECIMAL') this.answerDrafts[answer.questionId] = answer.valueNumber !== null ? Number(answer.valueNumber) : null;
              else if (type === 'MULTISELECT') this.answerDrafts[answer.questionId] = answer.valueJson ?? [];
              else if (type === 'DATE') this.answerDrafts[answer.questionId] = answer.valueDate;
              else if (type === 'DATETIME') this.answerDrafts[answer.questionId] = answer.valueTimestamp;
              else this.answerDrafts[answer.questionId] = answer.valueText;
            }
            // Ensure a placeholder answer row exists for every FILE_UPLOAD
            // question so its attachment slot (scoped to that answer id) has
            // somewhere to attach to as soon as the line is opened.
            const answered = new Set(aRes.data.map((a) => a.questionId));
            const missingFileQuestions = this.lineQuestions().filter((q) => q.questionType === 'FILE_UPLOAD' && !answered.has(q.id));
            if (missingFileQuestions.length > 0) {
              this.requirementService
                .saveAnswers(r.id, missingFileQuestions.map((q) => ({ questionId: q.id, value: null })))
                .subscribe({ next: (res) => { if (res.success) this.lineAnswers.set(res.data); } });
            }
          },
          error: () => { this.loadingLine.set(false); },
        });
      },
      error: () => { this.loadingLine.set(false); },
    });
  }

  /** The subset of the line's questionnaire that came from the generic Product-Type template. */
  protected typeTierQuestions() {
    return this.lineQuestions().filter((q) => q.tier === 'PRODUCT_TYPE');
  }

  /** The subset of the line's questionnaire that came from the specific Product's own template. */
  protected productTierQuestions() {
    return this.lineQuestions().filter((q) => q.tier === 'PRODUCT');
  }

  protected answerIdFor(questionId: string): string | undefined {
    return this.lineAnswers().find((a) => a.questionId === questionId)?.id;
  }

  /** Curried so `<app-product-question-fields>` can resolve each question's attachment parent from just its id. */
  protected questionAttachmentParentFn(requirementId: string): (questionId: string) => AttachmentParent {
    return (questionId: string) => ({ scope: 'QUESTION_ANSWER', productRequirementId: requirementId, answerId: this.answerIdFor(questionId) });
  }

  protected saveAnswers(requirementId: string): void {
    const answers = this.lineQuestions()
      .filter((q) => q.questionType !== 'FILE_UPLOAD')
      .map((q) => ({ questionId: q.id, value: this.answerDrafts[q.id] ?? null }));
    if (answers.length === 0) return;

    this.savingAnswers.set(true);
    this.requirementService.saveAnswers(requirementId, answers).subscribe({
      next: (res) => {
        this.savingAnswers.set(false);
        if (res.success) {
          this.toast.success('Answers saved.');
          this.lineAnswers.set(res.data);
        } else {
          this.toast.error(this.firstErrorMessage(res.error));
        }
      },
      error: (err: unknown) => {
        this.savingAnswers.set(false);
        this.toast.error(this.firstErrorMessage(extractApiError(err)));
      },
    });
  }

  protected saveFeasibility(r: ProductRequirement): void {
    this.savingFeasibility.set(true);
    this.requirementService.setFeasibility(r.id, { feasibilityStatus: this.feasibilityDraft, feasibilityNotes: this.feasibilityNotesDraft || undefined }).subscribe({
      next: (res) => {
        this.savingFeasibility.set(false);
        if (res.success) {
          this.toast.success('Feasibility updated.');
          this.load();
        } else {
          this.toast.error(this.firstErrorMessage(res.error));
        }
      },
      error: (err: unknown) => {
        this.savingFeasibility.set(false);
        this.toast.error(this.firstErrorMessage(extractApiError(err)));
      },
    });
  }
}
