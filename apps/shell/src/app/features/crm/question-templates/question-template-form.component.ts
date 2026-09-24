import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createProductQuestionTemplateSchema, PERMISSIONS, type PermissionCode } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { Product } from '../../purchase/models/purchase.models';
import { ProductService } from '../../purchase/services/purchase.service';
import type { CrmMasterRow } from '../models/crm-master.models';
import type { ProductQuestionTemplate } from '../models/product-requirement.models';
import { CrmMasterService } from '../services/crm-master.service';
import { ProductQuestionTemplateService } from '../services/product-question-template.service';
import { QuestionEditorComponent } from './question-editor.component';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';
type AppliesTo = 'PRODUCT_TYPE' | 'PRODUCT';

@Component({
  selector: 'app-question-template-form',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, QuestionEditorComponent, AutoCapitalizeDirective],
  templateUrl: './question-template-form.component.html',
})
export class QuestionTemplateFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly templateService = inject(ProductQuestionTemplateService);
  private readonly productService = inject(ProductService);
  private readonly crmMasterService = inject(CrmMasterService);
  private readonly permissions = inject(PermissionService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly productTypes = signal<CrmMasterRow[]>([]);
  protected readonly products = signal<Product[]>([]);

  protected readonly templateId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.templateId !== null && this.templateId !== 'new';
  protected readonly state = signal<LoadState>(this.isEdit ? 'loading' : 'ready');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly template = signal<ProductQuestionTemplate | null>(null);
  protected readonly appliesTo = signal<AppliesTo>('PRODUCT_TYPE');

  protected readonly form: FormGroup = this.fb.group({
    productTypeId: [''],
    productId: [''],
    templateName: ['', [Validators.required, Validators.maxLength(150)]],
    description: [''],
    isActive: [true],
  });

  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }
  protected readonly P = PERMISSIONS;

  constructor() {
    this.crmMasterService.list('product-types', { pageSize: 100, isActive: true }).subscribe({
      next: (res) => { if (res.success) this.productTypes.set(res.data.items); },
      error: () => undefined,
    });
    this.productService.list({ pageSize: 200, isActive: true }).subscribe({
      next: (res) => { if (res.success) this.products.set(res.data.items); },
      error: () => undefined,
    });
    if (this.isEdit) this.load();
  }

  protected setAppliesTo(value: AppliesTo): void {
    if (this.isEdit) return;
    this.appliesTo.set(value);
    if (value === 'PRODUCT_TYPE') this.form.patchValue({ productId: '' });
    else this.form.patchValue({ productTypeId: '' });
  }

  protected fieldError = fieldError;
  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  private load(): void {
    this.templateService.get(this.templateId!).subscribe({
      next: (res) => {
        if (res.success) {
          this.template.set(res.data);
          this.appliesTo.set(res.data.productId ? 'PRODUCT' : 'PRODUCT_TYPE');
          this.form.patchValue(res.data);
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

    if (this.isEdit) {
      this.saving.set(true);
      this.templateService.update(this.templateId!, payload).subscribe({
        next: (res) => {
          this.saving.set(false);
          if (res.success) {
            this.toast.success('Template updated.');
            this.template.set(res.data);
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
      return;
    }

    const validation = zodValidate(createProductQuestionTemplateSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    this.templateService.create(validation.data).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success('Template created.');
          void this.router.navigate(['/crm/question-templates', res.data.id]);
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
    void this.router.navigate(['/crm/question-templates']);
  }
}
