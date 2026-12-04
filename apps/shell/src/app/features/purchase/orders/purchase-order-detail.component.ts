import { DatePipe } from '@angular/common';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { PO_EDITABLE_STATUSES, PO_RECEIVABLE_STATUSES, amountInWords } from '@pon/shared';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { promptDialog } from '../../../shared/components/prompt-dialog/prompt-dialog.component';
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import type { Product, PurchaseOrder, PurchaseOrderAmendment, PurchaseOrderPrintData, Supplier, Warehouse } from '../models/purchase.models';
import { ProductService, PurchaseOrderService, SupplierService, WarehouseService } from '../services/purchase.service';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-purchase-order-detail',
  imports: [UnitPipe, 
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressSpinnerModule,
    StatusChipComponent,
    BreadcrumbComponent,
  ],
  templateUrl: './purchase-order-detail.component.html',
  styleUrl: './purchase-order-detail.component.scss',
})
export class PurchaseOrderDetailComponent {
  private readonly poService = inject(PurchaseOrderService);
  private readonly supplierService = inject(SupplierService);
  private readonly productService = inject(ProductService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);

  protected readonly orderId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly actionBusy = signal(false);

  protected readonly order = signal<PurchaseOrder | null>(null);
  protected readonly supplier = signal<Supplier | null>(null);
  protected readonly warehouse = signal<Warehouse | null>(null);
  private readonly productsById = signal<Map<string, Product>>(new Map());

  protected readonly canEdit = computed(() => {
    const status = this.order()?.status;
    return status !== undefined && (PO_EDITABLE_STATUSES as readonly string[]).includes(status);
  });
  protected readonly canSubmit = computed(() => this.order()?.status === 'DRAFT');
  protected readonly canDecide = computed(() => this.order()?.status === 'PENDING_APPROVAL');
  protected readonly canReceive = computed(() => {
    const status = this.order()?.status;
    return status !== undefined && (PO_RECEIVABLE_STATUSES as readonly string[]).includes(status);
  });
  protected readonly canCancel = computed(() => {
    const status = this.order()?.status;
    return status !== undefined && !['CANCELLED', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'CLOSED'].includes(status);
  });
  /** Only a committed order is amended; a draft is simply edited. */
  protected readonly canAmend = computed(() => {
    const status = this.order()?.status;
    return status === 'APPROVED' || status === 'PARTIALLY_RECEIVED';
  });

  protected readonly amendments = signal<PurchaseOrderAmendment[]>([]);

  /** Letterhead and line details for the A4 copy; null until loaded. */
  protected readonly printData = signal<PurchaseOrderPrintData | null>(null);

  protected readonly totalInWords = computed(() => {
    const po = this.order();
    return po ? amountInWords(Number(po.grandTotal), po.currency) : '';
  });

  /** Order tax split for the printed totals: IGST across states, otherwise half CGST and half SGST. */
  protected readonly taxSplit = computed(() => {
    const po = this.order();
    const tax = Number(po?.taxAmount ?? 0);
    if (this.printData()?.isInterState) return { igst: tax.toFixed(2), cgst: null, sgst: null };
    const cgst = Math.round((tax / 2) * 100) / 100;
    return { igst: null, cgst: cgst.toFixed(2), sgst: (tax - cgst).toFixed(2) };
  });

  constructor() {
    this.load();
  }

  protected productName(productId: string): string {
    return this.productsById().get(productId)?.productName ?? '—';
  }

  protected productSku(productId: string): string {
    return this.productsById().get(productId)?.sku ?? '';
  }

  protected load(): void {
    this.state.set('loading');
    this.poService.get(this.orderId).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.order.set(res.data);
        this.state.set('ready');
        this.loadRelated(res.data);
        this.loadAmendments();
        this.loadPrintData();
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  private loadRelated(po: PurchaseOrder): void {
    forkJoin({
      supplier: this.supplierService.get(po.supplierId),
      warehouse: this.warehouseService.get(po.warehouseId),
      products: this.productService.list({ pageSize: 100 }),
    }).subscribe({
      next: ({ supplier, warehouse, products }) => {
        if (supplier.success) this.supplier.set(supplier.data);
        if (warehouse.success) this.warehouse.set(warehouse.data);
        if (products.success) this.productsById.set(new Map(products.data.items.map((p) => [p.id, p])));
      },
      // Related lookups are decoration only — the PO itself already rendered.
      error: () => undefined,
    });
  }

  private loadPrintData(): void {
    this.poService.printData(this.orderId).subscribe({
      next: (res) => {
        if (!res.success) return;
        this.printData.set(res.data);
        // Opened from the list's Print button: print once the A4 copy has rendered.
        if (this.route.snapshot.queryParamMap.get('print')) {
          void this.router.navigate([], { queryParams: { print: null }, queryParamsHandling: 'merge', replaceUrl: true });
          setTimeout(() => window.print(), 300);
        }
      },
      // Only the printed copy needs this; the screen already rendered.
      error: () => undefined,
    });
  }

  /** Opens the browser print dialog against the A4 copy; "Save as PDF" produces the document. */
  protected print(): void {
    if (!this.printData()) {
      this.toast.error('The printable copy is still loading. Try again in a moment.');
      return;
    }
    window.print();
  }

  protected lineInfo(itemId: string) {
    return this.printData()?.lines[itemId] ?? null;
  }

  /** Line value before tax: what the tax % applies to. */
  protected lineTaxable(item: { lineTotal: string | number; taxAmount: string | number; freight: string | number }): string {
    return (Number(item.lineTotal) - Number(item.taxAmount) - Number(item.freight)).toFixed(2);
  }

  protected address(parts: Array<string | null | undefined>): string {
    return parts.filter((p) => !!p && String(p).trim()).join(', ');
  }

  protected companyAddress(): string {
    const c = this.printData()?.company;
    return c ? this.address([c.addressLine1, c.addressLine2, c.city, c.state, c.postalCode, c.country]) : '';
  }

  protected supplierAddress(): string {
    const s = this.printData()?.supplier;
    return s ? this.address([s.addressLine1, s.addressLine2, s.city, s.state, s.postalCode, s.country]) : '';
  }

  protected warehouseAddress(): string {
    const w = this.printData()?.warehouse;
    return w ? this.address([w.addressLine1, w.city, w.state, w.postalCode, w.country]) : '';
  }

  private loadAmendments(): void {
    this.poService.amendments(this.orderId).subscribe({
      next: (res) => {
        if (res.success) this.amendments.set(res.data);
      },
      // The history is supplementary — the order itself already rendered.
      error: () => undefined,
    });
  }

  protected edit(): void {
    void this.router.navigate(['/purchase/orders', this.orderId, 'edit']);
  }

  protected amend(): void {
    void this.router.navigate(['/purchase/orders', this.orderId, 'amend']);
  }

  protected amendmentStatusClass(status: string): string {
    return (
      {
        PENDING_APPROVAL: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
        ACCEPTED: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
        REVERTED: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
      }[status] ?? 'bg-gray-100 text-gray-600'
    );
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  protected receive(): void {
    void this.router.navigate(['/purchase/grns', 'new'], { queryParams: { purchaseOrderId: this.orderId } });
  }

  protected submitForApproval(): void {
    this.actionBusy.set(true);
    this.poService.submit(this.orderId).subscribe({
      next: (res) => {
        this.actionBusy.set(false);
        if (res.success) {
          this.order.set(res.data);
          this.toast.success('Submitted for approval.');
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
      title: decision === 'APPROVED' ? 'Approve purchase order' : 'Reject purchase order',
      label: 'Comments',
      confirmLabel: decision === 'APPROVED' ? 'Approve' : 'Reject',
      required: decision === 'REJECTED',
    }).subscribe((comments) => {
      if (comments === null) return;
      this.actionBusy.set(true);
      this.poService.decide(this.orderId, { decision, comments: comments || undefined }).subscribe({
        next: (res) => {
          this.actionBusy.set(false);
          if (res.success) {
            this.order.set(res.data);
            this.toast.success(decision === 'APPROVED' ? 'Approval recorded.' : 'Purchase order rejected.');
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

  protected cancelOrder(): void {
    promptDialog(this.dialog, {
      title: 'Cancel purchase order',
      label: 'Reason',
      confirmLabel: 'Cancel PO',
    }).subscribe((reason) => {
      if (!reason) return;
      this.actionBusy.set(true);
      this.poService.cancel(this.orderId, { reason }).subscribe({
        next: (res) => {
          this.actionBusy.set(false);
          if (res.success) {
            this.order.set(res.data);
            this.toast.success('Purchase order cancelled.');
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
    const po = this.order();
    if (!po) return;
    confirmDialog(this.dialog, {
      title: 'Delete purchase order',
      message: `Delete draft ${po.poNumber}? This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.poService.delete(this.orderId).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Purchase order deleted.');
            void this.router.navigate(['/purchase/orders']);
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }
}
