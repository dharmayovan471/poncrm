import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { PAYMENT_TERMS, SUPPLIER_STATUSES, createSupplierSchema, type CreateSupplierInput } from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { LookupRow } from '../models/purchase.models';
import { LookupService, SupplierService } from '../services/purchase.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-supplier-form',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './supplier-form.component.html',
})
export class SupplierFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly supplierService = inject(SupplierService);
  private readonly lookupService = inject(LookupService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);

  protected readonly supplierStatuses = SUPPLIER_STATUSES;
  protected readonly paymentTermOptions = PAYMENT_TERMS;

  protected readonly supplierCategories = signal<LookupRow[]>([]);
  protected readonly supplierTypes = signal<LookupRow[]>([]);

  protected readonly supplierId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.supplierId !== null && this.supplierId !== 'new';
  protected readonly state = signal<LoadState>(this.isEdit ? 'loading' : 'ready');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly form: FormGroup = this.fb.group({
    supplierCode: ['', [Validators.required, Validators.maxLength(30)]],
    supplierName: ['', [Validators.required, Validators.maxLength(200)]],
    supplierCategoryId: [''],
    supplierTypeId: [''],
    contactPerson: [''],
    email: [''],
    mobile: [''],
    alternateMobile: [''],
    website: [''],
    addressLine1: [''],
    addressLine2: [''],
    city: [''],
    state: [''],
    country: [''],
    postalCode: [''],
    gstNumber: [''],
    panNumber: [''],
    taxCategory: [''],
    currency: ['INR'],
    paymentTerms: [''],
    creditDays: [0],
    creditLimit: [0],
    bankName: [''],
    bankAccountNumber: [''],
    bankIfscSwift: [''],
    bankBranch: [''],
    status: ['ACTIVE'],
    remarks: [''],
  });

  constructor() {
    this.loadLookups();
    if (this.isEdit) this.load();
  }

  private loadLookups(): void {
    forkJoin({
      categories: this.lookupService.list('supplier-categories', { pageSize: 100, isActive: true }),
      types: this.lookupService.list('supplier-types', { pageSize: 100, isActive: true }),
    }).subscribe({
      next: ({ categories, types }) => {
        if (categories.success) this.supplierCategories.set(categories.data.items);
        if (types.success) this.supplierTypes.set(types.data.items);
      },
      // Both are optional on a supplier — the form stays usable without them.
      error: () => undefined,
    });
  }

  protected fieldError = fieldError;

  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  private load(): void {
    this.supplierService.get(this.supplierId!).subscribe({
      next: (res) => {
        if (res.success) {
          const s = res.data;
          this.form.patchValue({
            ...s,
            creditDays: s.creditDays ?? 0,
            creditLimit: s.creditLimit === null ? 0 : Number(s.creditLimit),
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

  /** Strips blanks and coerces numerics so the payload matches the shared Zod schema exactly. */
  private buildPayload(confirmDuplicate = false): Record<string, unknown> {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (value === '' || value === null) continue;
      payload[key] = value;
    }
    payload['creditDays'] = Number(raw['creditDays'] ?? 0);
    payload['creditLimit'] = Number(raw['creditLimit'] ?? 0);
    if (confirmDuplicate) payload['confirmDuplicate'] = true;
    return payload;
  }

  protected submit(confirmDuplicate = false): void {
    const payload = this.buildPayload(confirmDuplicate);

    // Validate with the same schema the API enforces, so errors match server-side.
    const validation = zodValidate(createSupplierSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    const request = this.isEdit
      ? this.supplierService.update(this.supplierId!, validation.data)
      : this.supplierService.create(validation.data as CreateSupplierInput);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.isEdit ? 'Supplier updated.' : 'Supplier created.');
          void this.router.navigate(['/purchase/suppliers']);
        } else {
          applyZodErrors(this.form, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.saving.set(false);
        const apiError = extractApiError(err);

        // 409 on create is the soft duplicate-name/GST warning — offer to proceed.
        if (!this.isEdit && apiError.message.startsWith('Possible duplicate')) {
          confirmDialog(this.dialog, {
            title: 'Possible duplicate supplier',
            message: `${apiError.message}. Create it anyway?`,
            confirmLabel: 'Create anyway',
            cancelLabel: 'Cancel',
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

  protected cancel(): void {
    void this.router.navigate(['/purchase/suppliers']);
  }
}
