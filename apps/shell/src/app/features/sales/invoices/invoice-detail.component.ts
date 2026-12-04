import { DatePipe } from '@angular/common';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { amountInWords, PAYMENT_METHODS, SALES_INVOICE_PAYABLE_STATUSES, recordSalesPaymentSchema } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { promptDialog } from '../../../shared/components/prompt-dialog/prompt-dialog.component';
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import type { SalesInvoice } from '../models/sales.models';
import { SalesInvoiceService } from '../services/sales.service';
import { DocumentPrintDialogComponent } from '../../../shared/components/document-print/document-print-dialog.component';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

/**
 * Read-only header/lines, plus payment recording — no edit route (an issued
 * invoice is immutable, matching Delivery/GRN) and no verify step (nothing
 * in this phase calls for one).
 */
@Component({
  selector: 'app-invoice-detail',
  imports: [UnitPipe, DatePipe, RouterLink, ReactiveFormsModule, MatButtonModule, MatIconModule, MatMenuModule, MatProgressSpinnerModule, StatusChipComponent, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './invoice-detail.component.html',
  styleUrl: './invoice-detail.component.scss',
})
export class InvoiceDetailComponent {
  private readonly invoiceService = inject(SalesInvoiceService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder);

  protected readonly paymentMethods = PAYMENT_METHODS;

  protected readonly invoiceId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly invoice = signal<SalesInvoice | null>(null);
  protected readonly paymentPanelOpen = signal(false);

  protected readonly canPay = computed(() => {
    const status = this.invoice()?.status;
    return status !== undefined && (SALES_INVOICE_PAYABLE_STATUSES as readonly string[]).includes(status);
  });
  protected readonly canCancel = computed(() => {
    const inv = this.invoice();
    return !!inv && inv.status !== 'CANCELLED' && Number(inv.paidAmount) === 0;
  });

  protected readonly paymentForm: FormGroup = this.fb.group({
    paymentDate: [new Date().toISOString().slice(0, 10), Validators.required],
    amount: [0, Validators.required],
    method: ['BANK_TRANSFER'],
    referenceNumber: [''],
    remarks: [''],
  });

  /** Rendered on the printed copy. */
  protected readonly totalInWords = computed(() => {
    const inv = this.invoice();
    return inv ? amountInWords(Number(inv.invoiceTotal)) : '';
  });

  constructor() {
    this.load();
  }

  /** Opens the browser print dialog against the A4 copy; "Save as PDF" produces the document. */
  protected print(): void {
    window.print();
  }

  protected companyAddress(): string {
    const c = this.invoice()?.company;
    if (!c) return '';
    return [c.addressLine1, c.addressLine2, [c.city, c.state].filter(Boolean).join(', '), c.postalCode, c.country].filter(Boolean).join(', ');
  }

  protected customerAddress(): string {
    const c = this.invoice()?.customer;
    if (!c) return '';
    return [c.addressLine1, c.addressLine2, [c.city, c.state].filter(Boolean).join(', '), c.postalCode, c.country].filter(Boolean).join(', ');
  }

  protected fieldError = fieldError;

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  protected load(): void {
    this.state.set('loading');
    this.invoiceService.get(this.invoiceId).subscribe({
      next: (res) => {
        if (res.success) {
          this.invoice.set(res.data);
          this.paymentForm.patchValue({ amount: Number(res.data.outstandingAmount) });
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

  protected submitPayment(): void {
    const raw = this.paymentForm.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      paymentDate: raw['paymentDate'],
      amount: Number(raw['amount']),
      method: raw['method'],
    };
    if (raw['referenceNumber']) payload['referenceNumber'] = raw['referenceNumber'];
    if (raw['remarks']) payload['remarks'] = raw['remarks'];

    const validation = zodValidate(recordSalesPaymentSchema, payload);
    if (!validation.success) {
      applyZodErrors(this.paymentForm, validation.fieldErrors);
      this.paymentForm.markAllAsTouched();
      this.toast.error('Please correct the highlighted fields.');
      return;
    }
    applyZodErrors(this.paymentForm, undefined);

    this.busy.set(true);
    this.invoiceService.recordPayment(this.invoiceId, validation.data).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.invoice.set(res.data);
          this.paymentForm.patchValue({ amount: Number(res.data.outstandingAmount) });
          this.paymentPanelOpen.set(false);
          this.toast.success('Payment recorded.');
        } else {
          applyZodErrors(this.paymentForm, res.error.fieldErrors);
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        const apiError = extractApiError(err);
        applyZodErrors(this.paymentForm, apiError.fieldErrors);
        this.toast.error(apiError.message);
      },
    });
  }

  protected cancelInvoice(): void {
    promptDialog(this.dialog, {
      title: 'Cancel invoice',
      label: 'Reason',
      confirmLabel: 'Cancel invoice',
      required: true,
    }).subscribe((reason) => {
      if (!reason) return;
      this.busy.set(true);
      this.invoiceService.cancel(this.invoiceId, { reason }).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.invoice.set(res.data);
            this.toast.success('Invoice cancelled.');
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
    });
  }

  /**
   * Prints through a configured template (spec §22). Kept alongside the
   * built-in print action rather than replacing it: the built-in layout is
   * the verified fallback for tenants that have configured no template.
   */
  protected printWithTemplate(): void {
    const doc = this.invoice();
    if (!doc) return;
    this.dialog.open(DocumentPrintDialogComponent, {
      width: '560px',
      data: {
        documentType: 'INVOICE',
        documentId: doc.id,
        documentNumber: doc.invoiceNumber,
        stampedVersionId: doc.templateVersionId ?? null,
      },
    });
  }
}
