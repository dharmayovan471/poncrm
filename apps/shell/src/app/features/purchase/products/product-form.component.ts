import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { PRODUCT_TYPES, createProductSchema, type CreateProductInput } from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { CrmMasterService } from '../../crm/services/crm-master.service';
import type { CrmMasterRow } from '../../crm/models/crm-master.models';
import { QuestionEditorComponent } from '../../crm/question-templates/question-editor.component';
import type { LookupRow } from '../models/purchase.models';
import { LookupService, ProductService } from '../services/purchase.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

const NUMERIC_FIELDS = [
  'conversionFactor',
  'minimumStock',
  'maximumStock',
  'reorderLevel',
  'reorderQuantity',
  'standardPurchasePrice',
  'standardSellingPrice',
  'costPrice',
  'minimumSellingPrice',
  'maximumSellingPrice',
] as const;

@Component({
  selector: 'app-product-form',
  imports: [FormsModule, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, QuestionEditorComponent, AutoCapitalizeDirective],
  templateUrl: './product-form.component.html',
})
export class ProductFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly productService = inject(ProductService);
  private readonly lookupService = inject(LookupService);
  private readonly crmMasterService = inject(CrmMasterService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly productTypes = PRODUCT_TYPES;

  protected readonly categories = signal<LookupRow[]>([]);
  protected readonly brands = signal<LookupRow[]>([]);
  protected readonly models = signal<LookupRow[]>([]);
  protected readonly uoms = signal<LookupRow[]>([]);
  protected readonly taxGroups = signal<LookupRow[]>([]);
  /** The new CRM classification (Software/Hardware/AMC/...) — distinct from the `productType` fixed enum above. */
  protected readonly crmProductTypes = signal<CrmMasterRow[]>([]);

  /** Top-level categories only; sub-categories are offered separately once a parent is chosen. */
  protected readonly topCategories = computed(() => this.categories().filter((c) => !c.parentId));
  protected readonly subCategories = computed(() => {
    const parentId = this.form?.get('productCategoryId')?.value as string | undefined;
    return parentId ? this.categories().filter((c) => c.parentId === parentId) : [];
  });

  protected readonly productId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.productId !== null && this.productId !== 'new';
  /** Lets `/crm/products/:id` alias this same screen with its own URL and breadcrumb — see `crm.routes.ts`. */
  protected readonly basePath = (this.route.snapshot.data['basePath'] as string) ?? '/purchase/products';
  protected readonly breadcrumbParent = (this.route.snapshot.data['breadcrumbParent'] as string) ?? 'Purchase';
  protected readonly state = signal<LoadState>(this.isEdit ? 'loading' : 'ready');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly form: FormGroup = this.fb.group({
    productCode: ['', [Validators.required, Validators.maxLength(30)]],
    sku: ['', [Validators.required, Validators.maxLength(50)]],
    productName: ['', [Validators.required, Validators.maxLength(200)]],
    productType: ['GOODS'],
    crmProductTypeId: [''],
    description: [''],
    productCategoryId: [''],
    subCategoryId: [''],
    brandId: [''],
    modelId: [''],
    uomId: [''],
    purchaseUomId: [''],
    salesUomId: [''],
    taxGroupId: [''],
    hsnSacCode: [''],
    barcode: [''],
    mpnNumber: [''],
    conversionFactor: [1],
    minimumStock: [0],
    maximumStock: [null as number | null],
    reorderLevel: [0],
    reorderQuantity: [0],
    standardPurchasePrice: [0],
    standardSellingPrice: [0],
    costPrice: [0],
    minimumSellingPrice: [null as number | null],
    maximumSellingPrice: [null as number | null],
    batchEnabled: [false],
    serialEnabled: [false],
    expiryEnabled: [false],
    isActive: [true],
    isCrmProduct: [true],
    isPurchaseItem: [true],
    isInventoryItem: [true],
  });

  constructor() {
    this.loadLookups();
    if (this.isEdit) {
      this.load();
    }
  }

  protected fieldError = fieldError;

  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  /** Clearing the parent category invalidates any sub-category chosen under it. */
  protected onCategoryChanged(): void {
    this.form.patchValue({ subCategoryId: '' });
  }

  private loadLookups(): void {
    forkJoin({
      categories: this.lookupService.list('product-categories', { pageSize: 100, isActive: true }),
      brands: this.lookupService.list('brands', { pageSize: 100, isActive: true }),
      models: this.lookupService.list('product-models', { pageSize: 100, isActive: true }),
      uoms: this.lookupService.list('uoms', { pageSize: 100, isActive: true }),
      taxGroups: this.lookupService.list('tax-groups', { pageSize: 100, isActive: true }),
      crmProductTypes: this.crmMasterService.list('product-types', { pageSize: 100, isActive: true }),
    }).subscribe({
      next: ({ categories, brands, models, uoms, taxGroups, crmProductTypes }) => {
        if (categories.success) this.categories.set(categories.data.items);
        if (brands.success) this.brands.set(brands.data.items);
        if (models.success) this.models.set(models.data.items);
        if (uoms.success) this.uoms.set(uoms.data.items);
        if (taxGroups.success) this.taxGroups.set(taxGroups.data.items);
        if (crmProductTypes.success) this.crmProductTypes.set(crmProductTypes.data.items);
      },
      // Lookups are optional on a product — the form stays usable without them.
      error: () => undefined,
    });
  }

  private load(): void {
    this.productService.get(this.productId!).subscribe({
      next: (res) => {
        if (res.success) {
          const p = res.data;
          this.form.patchValue({
            ...p,
            conversionFactor: Number(p.conversionFactor),
            minimumStock: Number(p.minimumStock),
            maximumStock: p.maximumStock === null ? null : Number(p.maximumStock),
            reorderLevel: Number(p.reorderLevel),
            reorderQuantity: Number(p.reorderQuantity),
            standardPurchasePrice: Number(p.standardPurchasePrice),
            standardSellingPrice: Number(p.standardSellingPrice),
            costPrice: Number(p.costPrice),
            minimumSellingPrice: p.minimumSellingPrice === null ? null : Number(p.minimumSellingPrice),
            maximumSellingPrice: p.maximumSellingPrice === null ? null : Number(p.maximumSellingPrice),
          });
          this.state.set('ready');
        } else {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (value === '' || value === null) continue;
      payload[key] = value;
    }
    for (const field of NUMERIC_FIELDS) {
      if (payload[field] !== undefined) payload[field] = Number(payload[field]);
    }

    const validation = zodValidate(createProductSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    const request = this.isEdit
      ? this.productService.update(this.productId!, validation.data)
      : this.productService.create(validation.data as CreateProductInput);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.isEdit ? 'Product updated.' : 'Product created.');
          void this.router.navigate([this.basePath]);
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
    void this.router.navigate([this.basePath]);
  }
}
