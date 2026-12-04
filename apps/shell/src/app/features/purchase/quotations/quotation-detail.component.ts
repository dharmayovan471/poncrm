import { DatePipe } from '@angular/common';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { Quotation } from '../models/procurement.models';
import type { Warehouse } from '../models/purchase.models';
import { QuotationService } from '../services/procurement.service';
import { WarehouseService } from '../services/purchase.service';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-quotation-detail',
  imports: [UnitPipe, DatePipe, RouterLink, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './quotation-detail.component.html',
})
export class QuotationDetailComponent {
  private readonly quotationService = inject(QuotationService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);

  protected readonly quotationId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly quotation = signal<Quotation | null>(null);
  protected readonly warehouses = signal<Warehouse[]>([]);

  protected readonly canSelect = computed(() => {
    const status = this.quotation()?.status;
    return status === 'RECEIVED' || status === 'UNDER_REVIEW';
  });
  protected readonly canConvert = computed(() => this.quotation()?.status === 'SELECTED');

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
    this.quotationService.get(this.quotationId).subscribe({
      next: (res) => {
        if (res.success) {
          this.quotation.set(res.data);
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

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  protected select(): void {
    confirmDialog(this.dialog, {
      title: 'Award this quotation',
      message: 'Award the business to this supplier? Other quotations on the same RFQ will be marked rejected.',
      confirmLabel: 'Award',
      cancelLabel: 'Cancel',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.quotationService.select(this.quotationId).subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.quotation.set(res.data);
            this.toast.success('Quotation awarded.');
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

  protected convert(): void {
    const warehouse = this.warehouses()[0];
    if (!warehouse) {
      this.toast.error('Create a warehouse before raising a purchase order.');
      return;
    }

    confirmDialog(this.dialog, {
      title: 'Create purchase order',
      message: `Create a draft purchase order from this quotation, delivering to ${warehouse.name}? The quoted prices carry across unchanged.`,
      confirmLabel: 'Create PO',
      cancelLabel: 'Cancel',
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.busy.set(true);
      this.quotationService
        .convert(this.quotationId, { warehouseId: warehouse.id, poDate: new Date().toISOString().slice(0, 10) })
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