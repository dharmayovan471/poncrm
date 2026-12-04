import { DatePipe, DecimalPipe } from '@angular/common';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { amountInWords, SALE_ORDER_DISPATCHABLE_STATUSES, SALE_ORDER_EDITABLE_STATUSES } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { promptDialog } from '../../../shared/components/prompt-dialog/prompt-dialog.component';
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import type { SaleOrder } from '../models/sales.models';
import { SaleOrderService } from '../services/sales.service';
import { DeliveryPlanCardComponent } from './delivery-plan-card.component';
import { DocumentPrintDialogComponent } from '../../../shared/components/document-print/document-print-dialog.component';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-sale-order-detail',
  imports: [UnitPipe, DatePipe, DecimalPipe, RouterLink, MatButtonModule, MatIconModule, MatMenuModule, MatProgressSpinnerModule, StatusChipComponent, BreadcrumbComponent, DeliveryPlanCardComponent],
  templateUrl: './sale-order-detail.component.html',
  styleUrl: './sale-order-detail.component.scss',
})
export class SaleOrderDetailComponent {
  private readonly orderService = inject(SaleOrderService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);

  protected readonly orderId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly actionBusy = signal(false);

  protected readonly order = signal<SaleOrder | null>(null);

  protected readonly canEdit = computed(() => {
    const status = this.order()?.status;
    return status !== undefined && (SALE_ORDER_EDITABLE_STATUSES as readonly string[]).includes(status);
  });
  protected readonly canSubmit = computed(() => this.order()?.status === 'DRAFT');
  protected readonly canDecide = computed(() => this.order()?.status === 'PENDING_APPROVAL');
  protected readonly canDeliver = computed(() => {
    const status = this.order()?.status;
    return status !== undefined && (SALE_ORDER_DISPATCHABLE_STATUSES as readonly string[]).includes(status);
  });
  protected readonly canCancel = computed(() => {
    const status = this.order()?.status;
    return status !== undefined && !['CANCELLED', 'FULFILLED'].includes(status);
  });
  protected readonly canDelete = computed(() => this.order()?.status === 'DRAFT');

  /** Rendered on the printed copy. */
  protected readonly totalInWords = computed(() => {
    const o = this.order();
    return o ? amountInWords(Number(o.grandTotal)) : '';
  });

  /**
   * The pre-tax value of a line — what "TOTAL PRICE" means on a customer-facing
   * order. `lineTotal` is tax-inclusive, so printing it there would overstate
   * the figure by the tax it already contains.
   */
  protected taxableAmount(item: { lineTotal: string; taxAmount: string }): number {
    return Math.round((Number(item.lineTotal) - Number(item.taxAmount)) * 100) / 100;
  }

  /** Sum of the pre-tax line values — the "SUB TOTAL" row. */
  protected readonly taxableSubtotal = computed(() => {
    const o = this.order();
    if (!o) return 0;
    return Math.round(o.items.reduce((acc, i) => acc + this.taxableAmount(i), 0) * 100) / 100;
  });

  /** Goods plus freight, before any tax — the second "Sub Total" on the printed ladder. */
  protected readonly subtotalWithFreight = computed(() => {
    const o = this.order();
    if (!o) return 0;
    return Math.round((this.taxableSubtotal() + Number(o.shippingCharge)) * 100) / 100;
  });

  /** Total ordered quantity, printed in the SUB TOTAL row's quantity column. */
  protected readonly totalQuantity = computed(() => {
    const o = this.order();
    if (!o) return 0;
    return o.items.reduce((acc, i) => acc + Number(i.quantity), 0);
  });

  /**
   * The single GST rate to print in the tax label, or null when lines carry
   * different rates — naming one of them would then be wrong.
   */
  protected readonly uniformTaxPercent = computed(() => {
    const items = this.order()?.items ?? [];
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
    const c = this.order()?.company;
    if (!c) return '';
    return [c.addressLine1, c.addressLine2, [c.city, c.state].filter(Boolean).join(', '), c.postalCode, c.country].filter(Boolean).join(', ');
  }

  protected customerAddress(): string {
    const c = this.order()?.customer;
    if (!c) return '';
    return [c.addressLine1, c.addressLine2, [c.city, c.state].filter(Boolean).join(', '), c.postalCode, c.country].filter(Boolean).join(', ');
  }

  protected load(): void {
    this.state.set('loading');
    this.orderService.get(this.orderId).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.order.set(res.data);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  protected edit(): void {
    void this.router.navigate(['/sales/orders', this.orderId, 'edit']);
  }

  protected submitForApproval(): void {
    this.actionBusy.set(true);
    this.orderService.submit(this.orderId).subscribe({
      next: (res) => {
        this.actionBusy.set(false);
        if (res.success) {
          this.order.set(res.data);
          this.toast.success(res.data.status === 'PENDING_APPROVAL' ? 'Submitted for approval.' : 'Order confirmed — no approval required.');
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

  protected decide(decision: 'APPROVED' | 'REJECTED'): void {
    promptDialog(this.dialog, {
      title: decision === 'APPROVED' ? 'Approve sale order' : 'Reject sale order',
      label: 'Comments',
      confirmLabel: decision === 'APPROVED' ? 'Approve' : 'Reject',
      required: decision === 'REJECTED',
    }).subscribe((comments) => {
      if (comments === null) return;
      this.actionBusy.set(true);
      this.orderService.decide(this.orderId, { decision, comments: comments || undefined }).subscribe({
        next: (res) => {
          this.actionBusy.set(false);
          if (res.success) {
            this.order.set(res.data);
            this.toast.success(decision === 'APPROVED' ? 'Approval recorded.' : 'Sale order rejected.');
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
  }

  /** Mirrors Purchase Order detail's receive() — hands off to a dedicated document instead of an inline dialog, since a delivery now has its own number, transport capture and history. */
  protected deliver(): void {
    void this.router.navigate(['/sales/deliveries', 'new'], { queryParams: { saleOrderId: this.orderId } });
  }

  protected cancelOrder(): void {
    promptDialog(this.dialog, {
      title: 'Cancel sale order',
      label: 'Reason',
      confirmLabel: 'Cancel Order',
      required: true,
    }).subscribe((reason) => {
      if (!reason) return;
      this.actionBusy.set(true);
      this.orderService.cancel(this.orderId, { reason }).subscribe({
        next: (res) => {
          this.actionBusy.set(false);
          if (res.success) {
            this.order.set(res.data);
            this.toast.success('Sale order cancelled.');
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
  }

  protected remove(): void {
    const order = this.order();
    if (!order) return;
    confirmDialog(this.dialog, {
      title: 'Delete sale order',
      message: `Delete draft ${order.orderNumber}? This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.orderService.delete(this.orderId).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Sale order deleted.');
            void this.router.navigate(['/sales/orders']);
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
    const doc = this.order();
    if (!doc) return;
    this.dialog.open(DocumentPrintDialogComponent, {
      width: '560px',
      data: {
        documentType: 'SALE_ORDER',
        documentId: doc.id,
        documentNumber: doc.orderNumber,
        stampedVersionId: doc.templateVersionId ?? null,
      },
    });
  }
}
