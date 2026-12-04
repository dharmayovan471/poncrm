import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { PO_STATUSES, type PoStatus } from '@pon/shared';
import { Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { DataTableCellDirective } from '../../../shared/components/data-table/data-table-cell.directive';
import {
  DataTableComponent,
  type DataTableColumn,
  type DataTablePageEvent,
  type DataTableSortEvent,
} from '../../../shared/components/data-table/data-table.component';
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import type { PurchaseOrderListRow } from '../models/purchase.models';
import { PurchaseOrderService } from '../services/purchase.service';

@Component({
  selector: 'app-purchase-order-list',
  imports: [
    DatePipe,
    MatButtonModule,
    MatIconModule,
    DataTableComponent,
    DataTableCellDirective,
    StatusChipComponent,
    BreadcrumbComponent,
  ],
  templateUrl: './purchase-order-list.component.html',
})
export class PurchaseOrderListComponent {
  private readonly poService = inject(PurchaseOrderService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly poStatuses = PO_STATUSES;

  protected readonly searchTerm = signal('');
  protected readonly status = signal<PoStatus | ''>('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<PurchaseOrderListRow[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'poNumber', label: 'PO #', sortable: true },
    { key: 'poDate', label: 'Date', sortable: true },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'expectedDeliveryDate', label: 'Expected' },
    { key: 'grandTotal', label: 'Total', sortable: true },
    { key: 'status', label: 'Status', sortable: true },
    { key: 'print', label: '' },
  ];

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.page.set(1);
      this.load();
    });
    this.load();
  }

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  protected onFilterChange(): void {
    this.page.set(1);
    this.load();
  }

  protected onPageChange(event: DataTablePageEvent): void {
    this.page.set(event.page);
    this.pageSize.set(event.pageSize);
    this.load();
  }

  protected onSortChange(event: DataTableSortEvent): void {
    this.sortBy.set(event.sortBy);
    this.sortDir.set(event.sortDir);
    this.load();
  }

  protected onRowClick(row: PurchaseOrderListRow): void {
    void this.router.navigate(['/purchase/orders', row.id]);
  }

  /** Opens the order and starts printing as soon as the A4 copy is ready. */
  protected printOrder(row: PurchaseOrderListRow, event: Event): void {
    event.stopPropagation();
    void this.router.navigate(['/purchase/orders', row.id], { queryParams: { print: 1 } });
  }

  protected createOrder(): void {
    void this.router.navigate(['/purchase/orders', 'new']);
  }

  private load(): void {
    this.loading.set(true);
    this.poService
      .list({
        search: this.searchTerm() || undefined,
        status: this.status() || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortBy: this.sortBy() as 'poNumber' | 'poDate' | 'grandTotal' | 'status' | 'createdAt',
        sortDir: this.sortDir(),
      })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          if (res.success) {
            this.rows.set(res.data.items);
            this.total.set(res.data.total);
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }
}
