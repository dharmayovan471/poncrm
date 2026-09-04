import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createOpportunitySchema } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { CrmMasterRow } from '../models/crm-master.models';
import type { Customer, CustomerDivision } from '../models/customer.models';
import { CrmMasterService } from '../services/crm-master.service';
import { CustomerDivisionService, CustomerService } from '../services/customer.service';
import { OpportunityService } from '../services/opportunity.service';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-opportunity-form',
  imports: [FormsModule, ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './opportunity-form.component.html',
})
export class OpportunityFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly opportunityService = inject(OpportunityService);
  private readonly customerService = inject(CustomerService);
  private readonly divisionService = inject(CustomerDivisionService);
  private readonly masterService = inject(CrmMasterService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly opportunityId = this.route.snapshot.paramMap.get('id');
  protected readonly isEdit = this.opportunityId !== null && this.opportunityId !== 'new';

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected readonly stages = signal<CrmMasterRow[]>([]);
  protected readonly territories = signal<CrmMasterRow[]>([]);
  protected readonly sources = signal<CrmMasterRow[]>([]);
  protected readonly customers = signal<Customer[]>([]);
  protected readonly customerTypes = signal<CrmMasterRow[]>([]);
  protected readonly customerTypeFilter = signal('');
  protected readonly divisions = signal<CustomerDivision[]>([]);

  /** Bumped on input so the weighted preview recomputes. */
  private readonly formVersion = signal(0);

  protected readonly form: FormGroup = this.fb.group({
    opportunityName: ['', [Validators.required, Validators.maxLength(255)]],
    customerId: [''],
    divisionId: [''],
    stageId: [''],
    expectedValue: [0],
    probabilityPercent: [null as number | null],
    expectedClosingDate: [''],
    territoryId: [''],
    sourceId: [''],
    remarks: [''],
  });

  /**
   * A local preview only. The server recomputes and stores its own figure —
   * this exists so the number is visible while typing.
   */
  protected readonly weightedPreview = computed(() => {
    this.formVersion();
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const value = Number(raw['expectedValue']) || 0;
    const explicit = raw['probabilityPercent'];
    const stage = this.stages().find((s) => s.id === raw['stageId']);
    const probability =
      explicit === null || explicit === '' ? Number(stage?.probabilityPercent ?? 0) : Number(explicit);
    return ((value * probability) / 100).toFixed(2);
  });

  constructor() {
    this.loadReferenceData();
  }

  protected fieldError = fieldError;

  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  protected onFieldChanged(): void {
    this.formVersion.update((v) => v + 1);
  }

  /** True when there are more customers than the dropdown could load. */
  protected readonly customersTruncated = signal(false);

  /**
   * Stages are required — without them the form cannot be submitted, so a
   * failure there is fatal. The rest are optional decoration: a territory list
   * that fails to load must not blank the whole form, which is what a single
   * forkJoin would do.
   */
  private loadReferenceData(): void {
    const active = { pageSize: 100, isActive: true, sortBy: 'sortOrder' as const, sortDir: 'asc' as const };

    this.masterService.list('lead-stages', active).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.stages.set(res.data.items);
        // Default to the tenant's opening stage so the probability preview
        // shows something real before the user touches anything.
        if (!this.isEdit) {
          const fallback = res.data.items.find((s) => s.isDefault) ?? res.data.items[0];
          if (fallback) this.form.patchValue({ stageId: fallback.id });
        }
        if (this.isEdit) this.loadOpportunity();
        else this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });

    this.masterService.list('territories', active).subscribe({
      next: (res) => { if (res.success) this.territories.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('lead-sources', active).subscribe({
      next: (res) => { if (res.success) this.sources.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('customer-types', active).subscribe({
      next: (res) => { if (res.success) this.customerTypes.set(res.data.items); },
      error: () => undefined,
    });
    this.loadCustomers();
  }

  /** Reloads the customer picker, filtered server-side by type when one is selected. */
  protected loadCustomers(): void {
    // 100 is the API's ceiling; a tenant with more accounts needs a searchable
    // picker rather than a longer list, so say so instead of truncating silently.
    this.customerService.list({ pageSize: 100, status: 'ACTIVE', customerTypeId: this.customerTypeFilter() || undefined }).subscribe({
      next: (res) => {
        if (!res.success) return;
        this.customers.set(res.data.items);
        this.customersTruncated.set(res.data.total > res.data.items.length);
      },
      error: () => undefined,
    });
  }

  /** Cascading: picking a customer loads its divisions and clears whatever division was previously chosen. */
  protected onCustomerChanged(): void {
    const customerId = this.form.get('customerId')?.value as string;
    this.form.patchValue({ divisionId: '' });
    if (!customerId) {
      this.divisions.set([]);
      return;
    }
    this.divisionService.list({ customerId, isActive: true, pageSize: 200 }).subscribe({
      next: (res) => { if (res.success) this.divisions.set(res.data.items); },
      error: () => undefined,
    });
  }

  private loadOpportunity(): void {
    this.opportunityService.get(this.opportunityId!).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        const d = res.data;
        this.form.patchValue({
          opportunityName: d.opportunityName,
          customerId: d.customerId ?? '',
          divisionId: d.divisionId ?? '',
          stageId: d.stageId,
          expectedValue: Number(d.expectedValue),
          probabilityPercent: Number(d.probabilityPercent),
          expectedClosingDate: d.expectedClosingDate ?? '',
          territoryId: d.territoryId ?? '',
          sourceId: d.sourceId ?? '',
          remarks: d.remarks ?? '',
        });
        // Stage changes go through the move endpoint so the history records
        // them; editing here would move a deal with no trail.
        this.form.get('stageId')?.disable();
        if (d.customerId) {
          this.divisionService.list({ customerId: d.customerId, isActive: true, pageSize: 200 }).subscribe({
            next: (divRes) => { if (divRes.success) this.divisions.set(divRes.data.items); },
            error: () => undefined,
          });
        }
        this.onFieldChanged();
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected cancel(): void {
    void this.router.navigate(this.isEdit ? ['/crm/opportunities', this.opportunityId] : ['/crm/pipeline']);
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;

    const payload: Record<string, unknown> = {
      opportunityName: raw['opportunityName'],
      expectedValue: Number(raw['expectedValue']) || 0,
    };
    for (const key of ['customerId', 'divisionId', 'territoryId', 'sourceId', 'expectedClosingDate', 'remarks']) {
      if (raw[key]) payload[key] = raw[key];
    }
    // The stage is only settable at creation; afterwards it moves via history.
    if (!this.isEdit && raw['stageId']) payload['stageId'] = raw['stageId'];
    if (raw['probabilityPercent'] !== null && raw['probabilityPercent'] !== '') {
      payload['probabilityPercent'] = Number(raw['probabilityPercent']);
    }

    const validation = zodValidate(createOpportunitySchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error(Object.values(validation.fieldErrors)[0]?.[0] ?? 'Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    const request = this.isEdit
      ? this.opportunityService.update(this.opportunityId!, validation.data)
      : this.opportunityService.create(validation.data);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.isEdit ? 'Opportunity updated.' : `${res.data.opportunityNumber} created.`);
          void this.router.navigate(['/crm/opportunities', res.data.id]);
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
}
