import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { SALE_ORDER_STATUSES, type SaleOrderStatus } from '@pon/shared';
import { Subject, debounceTime, forkJoin } from 'rxjs';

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
import {
  ListFiltersComponent,
  type FilterDef,
  type FilterOption,
  type FilterValues,
} from '../../../shared/components/list-filters/list-filters.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import { CustomerService } from '../../crm/services/customer.service';
import { WarehouseService } from '../../purchase/services/purchase.service';
import type { SaleOrderListRow } from '../models/sales.models';
import { SaleOrderService } from '../services/sales.service';

@Component({
  selector: 'app-sale-order-list',
  imports: [
    DatePipe,
    MatButtonModule,
    MatIconModule,
    DataTableComponent,
    DataTableCellDirective,
    StatusChipComponent,
    BreadcrumbComponent,
    ListFiltersComponent,
    MoneyPipe,
  ],
  templateUrl: './sale-order-list.component.html',
})
export class SaleOrderListComponent {
  private readonly orderService = inject(SaleOrderService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly customerService = inject(CustomerService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly searchInput$ = new Subject<string>();

  protected readonly statuses = SALE_ORDER_STATUSES;

  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<SaleOrderListRow[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'orderNumber', label: 'Order #', sortable: true, locked: true },
    { key: 'orderDate', label: 'Date', sortable: true },
    { key: 'customerName', label: 'Customer' },
    { key: 'warehouseName', label: 'Warehouse' },
    // Already on the row and never surfaced — it is what people chase an order for.
    { key: 'expectedDeliveryDate', label: 'Expected' },
    { key: 'grandTotal', label: 'Total', sortable: true, align: 'right' },
    { key: 'status', label: 'Status', sortable: true },
  ];

  /** Populated for the customer/warehouse pickers; empty until they load. */
  protected readonly customers = signal<FilterOption[]>([]);
  protected readonly warehouses = signal<FilterOption[]>([]);

  protected readonly filterValues = signal<FilterValues>({});

  protected readonly filterDefs = computed<FilterDef[]>(() => [
    {
      key: 'status',
      label: 'Status',
      kind: 'select',
      primary: true,
      options: this.statuses.map((s) => ({ value: s, label: this.label(s) })),
    },
    { key: 'customerId', label: 'Customer', kind: 'select', options: this.customers() },
    { key: 'warehouseId', label: 'Warehouse', kind: 'select', options: this.warehouses() },
    { key: 'dateFrom', label: 'From date', kind: 'date' },
    { key: 'dateTo', label: 'To date', kind: 'date' },
  ]);

  /** Says whether the list is empty because nothing exists or because a filter excluded it. */
  protected readonly emptyMessage = computed(() =>
    Object.entries(this.filterValues()).some(([, v]) => v)
      ? 'No sale orders match these filters.'
      : 'No sale orders yet. Create one directly or convert an accepted quotation.',
  );

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  constructor() {
    // Typing is debounced; changing a select is not, because that is a
    // deliberate single action and waiting 350ms after it feels broken.
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.page.set(1);
      this.load();
    });

    forkJoin({
      customers: this.customerService.list({ pageSize: 200 }),
      // Warehouse list caps at 100; customers allow 200. Passing 200 to both
      // made the whole forkJoin fail with a 422, which silently emptied both pickers.
      warehouses: this.warehouseService.list({ pageSize: 100, isActive: true }),
    }).subscribe(({ customers, warehouses }) => {
      if (customers.success) {
        this.customers.set(customers.data.items.map((c) => ({ value: c.id, label: c.customerName })));
      }
      if (warehouses.success) {
        this.warehouses.set(warehouses.data.items.map((w) => ({ value: w.id, label: w.name })));
      }
    });

    this.load();
  }

  protected onFiltersChange(values: FilterValues): void {
    const searchChanged = (values['search'] ?? '') !== (this.filterValues()['search'] ?? '');
    this.filterValues.set(values);
    if (searchChanged) {
      this.searchInput$.next(values['search'] ?? '');
      return;
    }
    this.page.set(1);
    this.load();
  }

  protected reload(): void {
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

  protected onRowClick(row: SaleOrderListRow): void {
    void this.router.navigate(['/sales/orders', row.id]);
  }

  protected createOrder(): void {
    void this.router.navigate(['/sales/orders', 'new']);
  }

  private load(): void {
    const f = this.filterValues();
    this.loading.set(true);
    this.orderService
      .list({
        search: f['search'] || undefined,
        status: (f['status'] as SaleOrderStatus) || undefined,
        customerId: f['customerId'] || undefined,
        warehouseId: f['warehouseId'] || undefined,
        dateFrom: f['dateFrom'] || undefined,
        dateTo: f['dateTo'] || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortBy: this.sortBy() as 'orderNumber' | 'orderDate' | 'grandTotal' | 'status' | 'createdAt',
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
