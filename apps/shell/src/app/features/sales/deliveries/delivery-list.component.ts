import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router } from '@angular/router';
import { DELIVERY_STATUSES, type DeliveryStatus } from '@pon/shared';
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
import { MoneyPipe, QuantityPipe } from '../../../shared/pipes/money.pipe';
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import { CustomerService } from '../../crm/services/customer.service';
import { WarehouseService } from '../../purchase/services/purchase.service';
import type { DeliveryListRow } from '../models/sales.models';
import { DeliveryService } from '../services/sales.service';

@Component({
  selector: 'app-delivery-list',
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
    QuantityPipe,
  ],
  templateUrl: './delivery-list.component.html',
})
export class DeliveryListComponent {
  private readonly deliveryService = inject(DeliveryService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly customerService = inject(CustomerService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly searchInput$ = new Subject<string>();

  protected readonly statuses = DELIVERY_STATUSES;

  /** Set when arriving from a Sale Order's "View deliveries" link. */
  protected readonly saleOrderId = signal(this.route.snapshot.queryParamMap.get('saleOrderId') ?? '');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<DeliveryListRow[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'deliveryNumber', label: 'Delivery #', sortable: true, locked: true },
    { key: 'deliveryDate', label: 'Date', sortable: true },
    { key: 'orderNumber', label: 'Order #' },
    { key: 'customerName', label: 'Customer' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'totalDeliveredQuantity', label: 'Delivered' , align: 'right' },
    { key: 'totalValue', label: 'Value' , align: 'right' },
    { key: 'status', label: 'Status', sortable: true },
  ];

  protected readonly customers = signal<FilterOption[]>([]);
  protected readonly warehouses = signal<FilterOption[]>([]);
  protected readonly filterValues = signal<FilterValues>({});

  protected readonly filterDefs = computed<FilterDef[]>(() => [
    {
      key: 'status',
      label: 'Status',
      kind: 'select',
      primary: true,
      options: this.statuses.map((v) => ({ value: v, label: this.label(v) })),
    },
    { key: 'customerId', label: 'Customer', kind: 'select', options: this.customers() },
    { key: 'warehouseId', label: 'Warehouse', kind: 'select', options: this.warehouses() },
    { key: 'dateFrom', label: 'From date', kind: 'date' },
    { key: 'dateTo', label: 'To date', kind: 'date' },
  ]);

  protected readonly emptyMessage = computed(() =>
    Object.entries(this.filterValues()).some(([, v]) => v)
      ? 'Nothing matches these filters.'
      : 'No deliveries yet. Ship against a confirmed order.',
  );

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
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

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.page.set(1);
      this.load();
    });

    forkJoin({
      customers: this.customerService.list({ pageSize: 200 }),
      warehouses: this.warehouseService.list({ pageSize: 100, isActive: true }),
    }).subscribe(({ customers, warehouses }) => {
      if (customers.success) this.customers.set(customers.data.items.map((c) => ({ value: c.id, label: c.customerName })));
      if (warehouses.success) this.warehouses.set(warehouses.data.items.map((w) => ({ value: w.id, label: w.name })));
    });

    this.load();
  }

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  protected clearSoFilter(): void {
    this.saleOrderId.set('');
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

  protected onRowClick(row: DeliveryListRow): void {
    void this.router.navigate(['/sales/deliveries', row.id]);
  }

  protected createDelivery(): void {
    void this.router.navigate(['/sales/deliveries', 'new']);
  }

  private load(): void {
    const f = this.filterValues();
    this.loading.set(true);
    this.deliveryService
      .list({
        search: f['search'] || undefined,
        status: (f['status'] as DeliveryStatus) || undefined,
        customerId: f['customerId'] || undefined,
        warehouseId: f['warehouseId'] || undefined,
        dateFrom: f['dateFrom'] || undefined,
        dateTo: f['dateTo'] || undefined,
        saleOrderId: this.saleOrderId() || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortBy: this.sortBy() as 'deliveryNumber' | 'deliveryDate' | 'status' | 'createdAt',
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
