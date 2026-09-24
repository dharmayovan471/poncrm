import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { createNegotiationSchema } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { Contact } from '../../crm/models/customer.models';
import { ContactService } from '../../crm/services/customer.service';
import type { SalesQuotation } from '../models/sales.models';
import { NegotiationService, SalesQuotationService } from '../services/sales.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

/** Opens a structured negotiation on a quotation — spec §5: captured fields, not a text box. */
@Component({
  selector: 'app-negotiation-form',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './negotiation-form.component.html',
})
export class NegotiationFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly quotationService = inject(SalesQuotationService);
  private readonly contactService = inject(ContactService);
  private readonly negotiationService = inject(NegotiationService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly quotationId = this.route.snapshot.queryParamMap.get('quotationId') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly quotation = signal<SalesQuotation | null>(null);
  protected readonly contacts = signal<Contact[]>([]);

  protected readonly form: FormGroup = this.fb.group({
    customerContactId: [''],
    negotiationType: [''],
    customerRequest: [''],
    currentOffer: [0, [Validators.required, Validators.min(0)]],
    customerExpectedPrice: [''],
    proposedPrice: [''],
    discountPercent: [''],
    commercialTerms: [''],
    paymentTerms: [''],
    deliveryTerms: [''],
    validUntil: [''],
    remarks: [''],
  });

  constructor() {
    if (!this.quotationId) {
      this.errorMessage.set('No quotation selected.');
      this.state.set('error');
      return;
    }
    this.load();
  }

  protected fieldError = fieldError;
  protected hasError(name: string): boolean {
    return fieldError(this.form.get(name)) !== null;
  }

  private load(): void {
    this.quotationService.get(this.quotationId).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.quotation.set(res.data);
        this.form.patchValue({ currentOffer: Number(res.data.grandTotal) });
        this.contactService.list({ customerId: res.data.customerId, pageSize: 200 }).subscribe({
          next: (contactsRes) => {
            if (contactsRes.success) this.contacts.set(contactsRes.data.items);
            this.state.set('ready');
          },
          error: () => this.state.set('ready'),
        });
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected submit(): void {
    const raw = this.form.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = { quotationId: this.quotationId, currentOffer: Number(raw['currentOffer']) };
    for (const key of ['customerContactId', 'negotiationType', 'customerRequest', 'commercialTerms', 'paymentTerms', 'deliveryTerms', 'validUntil', 'remarks']) {
      if (raw[key]) payload[key] = raw[key];
    }
    for (const key of ['customerExpectedPrice', 'proposedPrice', 'discountPercent']) {
      if (raw[key] !== '' && raw[key] !== null) payload[key] = Number(raw[key]);
    }

    const validation = zodValidate(createNegotiationSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.form, validation.fieldErrors);
      this.form.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.form, undefined);

    this.saving.set(true);
    this.negotiationService.create(validation.data).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(`Negotiation ${res.data.negotiationNumber} started.`);
          void this.router.navigate(['/sales/negotiations', res.data.id]);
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
    void this.router.navigate(['/sales/quotations', this.quotationId]);
  }
}
