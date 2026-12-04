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
import { INVOICE_PAYABLE_STATUSES, PAYMENT_METHODS, amountInWords, recordPaymentSchema } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { applyZodErrors, fieldError, zodValidate } from '../../../core/validation/zod-form';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { promptDialog } from '../../../shared/components/prompt-dialog/prompt-dialog.component';
import type { PurchaseInvoice } from '../models/invoice.models';
import { PurchaseInvoiceService } from '../services/invoice.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

const STATUS_CLASS: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  RECEIVED: 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  VERIFIED: 'bg-purple-50 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  PARTIALLY_PAID: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  PAID: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  CANCELLED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};

/**
 * Invoice detail plus the printable copy.
 *
 * The A4 document is rendered from the same server payload as the screen and
 * printed via the browser, so what comes out of "Download PDF" is exactly what
 * is stored in Postgres — no figure is recomputed or formatted client-side on
 * its way to the page.
 */
@Component({
  selector: 'app-invoice-detail',
  imports: [UnitPipe, DatePipe,
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressSpinnerModule,
    BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './invoice-detail.component.html',
  styleUrl: './invoice-detail.component.scss',
})
export class InvoiceDetailComponent {
  private readonly invoiceService = inject(PurchaseInvoiceService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder);

  protected readonly paymentMethods = PAYMENT_METHODS;

  protected readonly invoiceId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly invoice = signal<PurchaseInvoice | null>(null);
  protected readonly paymentPanelOpen = signal(false);

  protected readonly canVerify = computed(() => {
    const status = this.invoice()?.status;
    return status === 'RECEIVED' || status === 'DRAFT';
  });
  protected readonly canPay = computed(() => {
    const status = this.invoice()?.status;
    return status !== undefined && (INVOICE_PAYABLE_STATUSES as readonly string[]).includes(status);
  });
  protected readonly canCancel = computed(() => {
    const inv = this.invoice();
    return !!inv && inv.status !== 'CANCELLED' && Number(inv.paidAmount) === 0;
  });
  protected readonly isInterState = computed(() => this.invoice()?.isInterState === '1');

  /** Rendered on the printed copy, as the spec requires. */
  protected readonly totalInWords = computed(() => {
    const inv = this.invoice();
    return inv ? amountInWords(Number(inv.invoiceTotal), inv.currency) : '';
  });

  protected readonly paymentForm: FormGroup = this.fb.group({
    paymentDate: [new Date().toISOString().slice(0, 10), Validators.required],
    amount: [0, Validators.required],
    method: ['BANK_TRANSFER'],
    referenceNumber: [''],
    remarks: [''],
  });

  constructor() {
    this.load();
  }

  protected fieldError = fieldError;

  protected statusClass(status: string): string {
    return STATUS_CLASS[status] ?? STATUS_CLASS['DRAFT']!;
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  protected companyAddress(): string {
    const c = this.invoice()?.company;
    if (!c) return '';
    return [c.addressLine1, c.addressLine2, [c.city, c.state].filter(Boolean).join(', '), c.postalCode, c.country]
      .filter(Boolean)
      .join(', ');
  }

  protected supplierAddress(): string {
    const s = this.invoice()?.supplier;
    if (!s) return '';
    return [s.addressLine1, s.addressLine2, [s.city, s.state].filter(Boolean).join(', '), s.postalCode, s.country]
      .filter(Boolean)
      .join(', ');
  }

  protected warehouseAddress(): string {
    const w = this.invoice()?.warehouse;
    if (!w) return '';
    return [w.addressLine1, [w.city, w.state].filter(Boolean).join(', '), w.postalCode, w.country]
      .filter(Boolean)
      .join(', ');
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

  /** Opens the browser print dialog against the A4 copy; "Save as PDF" produces the document. */
  protected print(): void {
    window.print();
  }

  protected verify(): void {
    confirmDialog(this.dialog, {
      title: 'Verify invoice',
      message: 'Verify this invoice for payment? Its lines can no longer be edited afterwards.',
      confirmLabel: 'Verify',
      cancelLabel: 'Cancel',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.invoiceService.verify(this.invoiceId).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.invoice.set(res.data);
            this.toast.success('Invoice verified.');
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

  protected submitPayment(): void {
    const raw = this.paymentForm.getRawValue() as Record<string, unknown>;
    const payload: Record<string, unknown> = {
      paymentDate: raw['paymentDate'],
      amount: Number(raw['amount']),
      method: raw['method'],
    };
    if (raw['referenceNumber']) payload['referenceNumber'] = raw['referenceNumber'];
    if (raw['remarks']) payload['remarks'] = raw['remarks'];

    const validation = zodValidate(recordPaymentSchema, payload);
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
}
