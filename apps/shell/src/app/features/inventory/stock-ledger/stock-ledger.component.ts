import { DatePipe } from '@angular/common';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { Component, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute } from '@angular/router';
import { forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { DataTableCellDirective } from '../../../shared/components/data-table/data-table-cell.directive';
import {
  DataTableComponent,
  type DataTableColumn,
  type DataTablePageEvent,
} from '../../../shared/components/data-table/data-table.component';
import type { Product, StockLedgerRow, Warehouse } from '../../purchase/models/purchase.models';
import { InventoryService, ProductService, WarehouseService } from '../../purchase/services/purchase.service';

/**
 * Strictly read-only. The ledger is append-only in the database and there is
 * no update or delete endpoint anywhere in the API — so this screen offers no
 * edit affordance of any kind, by design.
 */
@Component({
  selector: 'app-stock-ledger',
  imports: [UnitPipe, DatePipe, MatIconModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent],
  templateUrl: './stock-ledger.component.html',
})
export class StockLedgerComponent {
  private readonly inventoryService = inject(InventoryService);
  private readonly productService = inject(ProductService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);

  protected readonly products = signal<Product[]>([]);
  protected readonly warehouses = signal<Warehouse[]>([]);

  protected readonly productId = signal(this.route.snapshot.queryParamMap.get('productId') ?? '');
  protected readonly warehouseId = signal(this.route.snapshot.queryParamMap.get('warehouseId') ?? '');
  protected readonly dateFrom = signal('');
  protected readonly dateTo = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(50);

  protected readonly loading = signal(false);
  protected readonly rows = signal<StockLedgerRow[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'txnDate', label: 'Date' },
    { key: 'referenceNumber', label: 'Reference' },
    { key: 'txnType', label: 'Type' },
    { key: 'productName', label: 'Product' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'batchNumber', label: 'Batch' },
    { key: 'openingQuantity', label: 'Opening' },
    { key: 'inQuantity', label: 'In' },
    { key: 'outQuantity', label: 'Out' },
    { key: 'balanceQuantity', label: 'Balance' },
    { key: 'balanceUnitCost', label: 'Avg cost' },
    { key: 'stockValue', label: 'Value' },
  ];

  constructor() {
    forkJoin({
      products: this.productService.list({ pageSize: 100 }),
      warehouses: this.warehouseService.list({ pageSize: 100 }),
    }).subscribe({
      next: ({ products, warehouses }) => {
        if (products.success) this.products.set(products.data.items);
        if (warehouses.success) this.warehouses.set(warehouses.data.items);
      },
      error: () => undefined,
    });

    this.load();
  }

  protected onFilterChange(): void {
    this.page.set(1);
    this.load();
  }

  protected clearFilters(): void {
    this.productId.set('');
    this.warehouseId.set('');
    this.dateFrom.set('');
    this.dateTo.set('');
    this.onFilterChange();
  }

  protected onPageChange(event: DataTablePageEvent): void {
    this.page.set(event.page);
    this.pageSize.set(event.pageSize);
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.inventoryService
      .ledger({
        productId: this.productId() || undefined,
        warehouseId: this.warehouseId() || undefined,
        dateFrom: this.dateFrom() || undefined,
        dateTo: this.dateTo() || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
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
