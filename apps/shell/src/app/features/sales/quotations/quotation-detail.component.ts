import { DatePipe, DecimalPipe } from '@angular/common';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { amountInWords, SALES_QUOTATION_EDITABLE_STATUSES } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import type { Warehouse } from '../../purchase/models/purchase.models';
import { WarehouseService } from '../../purchase/services/purchase.service';
import type { SalesQuotation } from '../models/sales.models';
import { SalesQuotationService } from '../services/sales.service';
import { openConvertQuotationDialog } from './convert-quotation-dialog.component';
import { NegotiationsPanelComponent } from './negotiations/negotiations-panel.component';
import { QuotationRevisionsPanelComponent } from './revisions/quotation-revisions-panel.component';
import { DocumentPrintDialogComponent } from '../../../shared/components/document-print/document-print-dialog.component';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-quotation-detail',
  imports: [UnitPipe, 
    DatePipe,
    DecimalPipe,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressSpinnerModule,
    StatusChipComponent,
    BreadcrumbComponent,
    QuotationRevisionsPanelComponent,
    NegotiationsPanelComponent,
  ],
  templateUrl: './quotation-detail.component.html',
  styleUrl: './quotation-detail.component.scss',
})
export class QuotationDetailComponent {
  private readonly quotationService = inject(SalesQuotationService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);

  protected readonly quotationId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly actionBusy = signal(false);

  protected readonly quotation = signal<SalesQuotation | null>(null);
  protected readonly warehouses = signal<Warehouse[]>([]);

  protected readonly canEdit = computed(() => {
    const status = this.quotation()?.status;
    return status !== undefined && (SALES_QUOTATION_EDITABLE_STATUSES as readonly string[]).includes(status);
  });
  protected readonly canSend = computed(() => this.quotation()?.status === 'DRAFT');
  protected readonly canDecide = computed(() => this.quotation()?.status === 'SENT');
  protected readonly canConvert = computed(() => this.quotation()?.status === 'ACCEPTED');
  protected readonly canDelete = computed(() => this.quotation()?.status === 'DRAFT');
  /** Revisions and negotiations both start once a quotation has left DRAFT — see quotation-revision.service.ts's own rule. */
  protected readonly canManageCommercial = computed(() => {
    const status = this.quotation()?.status;
    return status !== undefined && status !== 'DRAFT' && status !== 'CONVERTED';
  });

  /** Rendered on the printed copy. */
  protected readonly totalInWords = computed(() => {
    const q = this.quotation();
    return q ? amountInWords(Number(q.grandTotal)) : '';
  });

  /**
   * The pre-tax value of a line — what a customer-facing document means by
   * "Taxable Amount". `lineTotal` is tax-inclusive, so printing it in that
   * column overstates the figure by the tax it already contains.
   */
  protected taxableAmount(item: { lineTotal: string; taxAmount: string }): number {
    return Math.round((Number(item.lineTotal) - Number(item.taxAmount)) * 100) / 100;
  }

  /** Sum of the pre-tax line values — the "SUB-TOTAL AMOUNT" on the printed copy. */
  protected readonly taxableSubtotal = computed(() => {
    const q = this.quotation();
    if (!q) return 0;
    return Math.round(q.items.reduce((acc, i) => acc + this.taxableAmount(i), 0) * 100) / 100;
  });

  /**
   * The single GST rate to print in the tax label ("GST 18%"), or null when
   * lines carry different rates — in which case naming one of them would be
   * wrong, and the bare "GST" label is the honest option.
   */
  protected readonly uniformTaxPercent = computed(() => {
    const items = this.quotation()?.items ?? [];
    if (!items.length) return null;
    const rates = new Set(items.map((i) => Number(i.taxPercent)));
    return rates.size === 1 ? [...rates][0]! : null;
  });

  constructor() {
    this.load();
  }

  /** Opens the browser print dialog against the A4 copy; "Save as PDF" produces the document. */
  protected print(): void {
    window.print();
  }

  protected companyAddress(): string {
    const c = this.quotation()?.company;
    if (!c) return '';
    return [c.addressLine1, c.addressLine2, [c.city, c.state].filter(Boolean).join(', '), c.postalCode, c.country].filter(Boolean).join(', ');
  }

  protected customerAddress(): string {
    const c = this.quotation()?.customer;
    if (!c) return '';
    return [c.addressLine1, c.addressLine2, [c.city, c.state].filter(Boolean).join(', '), c.postalCode, c.country].filter(Boolean).join(', ');
  }

  protected load(): void {
    this.state.set('loading');
    this.quotationService.get(this.quotationId).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.quotation.set(res.data);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected edit(): void {
    void this.router.navigate(['/sales/quotations', this.quotationId, 'edit']);
  }

  protected send(): void {
    this.decide('SENT');
  }

  protected accept(): void {
    this.decide('ACCEPTED');
  }

  protected reject(): void {
    this.decide('REJECTED');
  }

  private decide(status: 'SENT' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED'): void {
    this.actionBusy.set(true);
    this.quotationService.decide(this.quotationId, { status }).subscribe({
      next: (res) => {
        this.actionBusy.set(false);
        if (res.success) {
          this.quotation.set(res.data);
          this.toast.success(`Quotation marked ${status.toLowerCase()}.`);
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.actionBusy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  /** Warehouses only need to load once the user actually opens the conversion dialog. */
  protected convert(): void {
    const quotation = this.quotation();
    if (!quotation) return;
    this.warehouseService.list({ pageSize: 100, isActive: true }).subscribe({
      next: (res) => {
        if (!res.success) {
          this.toast.error(res.error.message);
          return;
        }
        this.warehouses.set(res.data.items);
        openConvertQuotationDialog(this.dialog, { quotationNumber: quotation.quotationNumber, warehouses: res.data.items }).subscribe((input) => {
          if (!input) return;
          this.actionBusy.set(true);
          this.quotationService.convert(this.quotationId, input).subscribe({
            next: (res) => {
              this.actionBusy.set(false);
              if (res.success) {
                this.toast.success(`Converted to sale order ${res.data.orderNumber}.`);
                void this.router.navigate(['/sales/orders', res.data.id]);
              } else {
                this.toast.error(res.error.message);
              }
            },
            error: (err: unknown) => {
              this.actionBusy.set(false);
              this.toast.error(extractApiError(err).message);
            },
          });
        });
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected remove(): void {
    const quotation = this.quotation();
    if (!quotation) return;
    confirmDialog(this.dialog, {
      title: 'Delete quotation',
      message: `Delete draft ${quotation.quotationNumber}? This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.quotationService.delete(this.quotationId).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Quotation deleted.');
            void this.router.navigate(['/sales/quotations']);
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /**
   * Prints through a configured template (spec §22). Kept alongside the
   * built-in print action rather than replacing it: the built-in layout is
   * the verified fallback for tenants that have configured no template.
   */
  protected printWithTemplate(): void {
    const doc = this.quotation();
    if (!doc) return;
    this.dialog.open(DocumentPrintDialogComponent, {
      width: '560px',
      data: {
        documentType: 'QUOTATION',
        documentId: doc.id,
        documentNumber: doc.quotationNumber,
        stampedVersionId: doc.templateVersionId ?? null,
      },
    });
  }
}
