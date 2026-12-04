import { DatePipe } from '@angular/common';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { ComparisonCell, QuotationComparison } from '../models/procurement.models';
import type { Warehouse } from '../models/purchase.models';
import { QuotationService, RfqService } from '../services/procurement.service';
import { WarehouseService } from '../services/purchase.service';

type LoadState = 'loading' | 'ready' | 'error';

/**
 * Side-by-side supplier comparison for one RFQ (spec §8).
 *
 * "Best" is decided on LINE TOTAL, not headline unit rate — a cheaper rate
 * carrying heavier freight or tax can cost more overall, and highlighting the
 * lowest rate would point buyers at the wrong supplier. The screen shows both
 * numbers so the reason for the pick is visible.
 */
@Component({
  selector: 'app-quotation-comparison',
  imports: [UnitPipe, 
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    BreadcrumbComponent,
  ],
  templateUrl: './quotation-comparison.component.html',
})
export class QuotationComparisonComponent {
  private readonly rfqService = inject(RfqService);
  private readonly quotationService = inject(QuotationService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);

  protected readonly rfqId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly comparison = signal<QuotationComparison | null>(null);
  protected readonly warehouses = signal<Warehouse[]>([]);

  /** How many product rows each supplier wins — a quick "who is strongest overall" read. */
  protected readonly winCounts = computed(() => {
    const data = this.comparison();
    if (!data) return new Map<string, number>();
    const counts = new Map<string, number>();
    for (const row of data.rows) {
      if (!row.bestQuotationId) continue;
      counts.set(row.bestQuotationId, (counts.get(row.bestQuotationId) ?? 0) + 1);
    }
    return counts;
  });

  protected readonly alreadyAwarded = computed(() =>
    (this.comparison()?.quotations ?? []).some((q) => q.status === 'CONVERTED_TO_PO'),
  );

  constructor() {
    this.load();
    this.warehouseService.list({ pageSize: 100, isActive: true }).subscribe({
      next: (res) => {
        if (res.success) this.warehouses.set(res.data.items);
      },
      error: () => undefined,
    });
  }

  protected load(): void {
    this.state.set('loading');
    this.rfqService.comparison(this.rfqId).subscribe({
      next: (res) => {
        if (res.success) {
          this.comparison.set(res.data);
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

  protected cellFor(cells: ComparisonCell[], quotationId: string): ComparisonCell | undefined {
    return cells.find((cell) => cell.quotationId === quotationId);
  }

  protected isBest(row: { bestQuotationId: string | null }, quotationId: string): boolean {
    return row.bestQuotationId === quotationId;
  }

  protected wins(quotationId: string): number {
    return this.winCounts().get(quotationId) ?? 0;
  }

  protected isBestOverall(quotationId: string): boolean {
    return this.comparison()?.bestOverall?.quotationId === quotationId;
  }

  protected select(quotationId: string, supplierName: string): void {
    confirmDialog(this.dialog, {
      title: 'Award to this supplier',
      message: `Award this RFQ to ${supplierName}? Every other quotation on it will be marked rejected.`,
      confirmLabel: 'Award',
      cancelLabel: 'Cancel',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.quotationService.select(quotationId).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.toast.success(`Awarded to ${supplierName}.`);
            this.load();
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

  protected convert(quotationId: string, supplierName: string): void {
    const warehouse = this.warehouses()[0];
    if (!warehouse) {
      this.toast.error('Create a warehouse before raising a purchase order.');
      return;
    }

    confirmDialog(this.dialog, {
      title: 'Create purchase order',
      message: `Create a draft purchase order for ${supplierName}, delivering to ${warehouse.name}? The quoted prices carry across unchanged.`,
      confirmLabel: 'Create PO',
      cancelLabel: 'Cancel',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.quotationService
        .convert(quotationId, { warehouseId: warehouse.id, poDate: new Date().toISOString().slice(0, 10) })
        .subscribe({
          next: (res) => {
            this.busy.set(false);
            if (res.success) {
              this.toast.success(`${res.data.poNumber} created.`);
              void this.router.navigate(['/purchase/orders', res.data.id]);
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