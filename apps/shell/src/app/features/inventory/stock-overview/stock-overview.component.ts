import { DatePipe } from '@angular/common';
import { UnitPipe } from '../../../shared/units/unit.pipe';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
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
import type { StockBalanceRow, Warehouse } from '../../purchase/models/purchase.models';
import { InventoryService, WarehouseService } from '../../purchase/services/purchase.service';

@Component({
  selector: 'app-stock-overview',
  imports: [UnitPipe, DatePipe, MatIconModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent],
  templateUrl: './stock-overview.component.html',
})
export class StockOverviewComponent {
  private readonly inventoryService = inject(InventoryService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly warehouses = signal<Warehouse[]>([]);

  protected readonly searchTerm = signal('');
  protected readonly warehouseId = signal('');
  protected readonly lowStockOnly = signal(false);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('productName');
  protected readonly sortDir = signal<'asc' | 'desc'>('asc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<StockBalanceRow[]>([]);
  protected readonly total = signal(0);

  /** Value of the rows currently on screen — labelled as such, not presented as a company-wide total. */
  protected readonly pageValue = computed(() =>
    this.rows().reduce((sum, row) => sum + Number(row.stockValue), 0).toFixed(2),
  );

  protected readonly columns: DataTableColumn[] = [
    { key: 'productName', label: 'Product', sortable: true },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'quantity', label: 'On hand', sortable: true },
    { key: 'reorderLevel', label: 'Reorder level' },
    { key: 'avgUnitCost', label: 'Avg cost' },
    { key: 'stockValue', label: 'Stock value', sortable: true },
    { key: 'lastMovementAt', label: 'Last movement' },
  ];

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.page.set(1);
      this.load();
    });

    forkJoin({ warehouses: this.warehouseService.list({ pageSize: 100, isActive: true }) }).subscribe({
      next: ({ warehouses }) => {
        if (warehouses.success) this.warehouses.set(warehouses.data.items);
      },
      error: () => undefined,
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

  protected toggleLowStock(): void {
    this.lowStockOnly.update((v) => !v);
    this.onFilterChange();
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

  protected isLow(row: StockBalanceRow): boolean {
    return Number(row.quantity) <= Number(row.reorderLevel);
  }

  protected viewLedger(row: StockBalanceRow): void {
    void this.router.navigate(['/inventory/ledger'], {
      queryParams: { productId: row.productId, warehouseId: row.warehouseId },
    });
  }

  private load(): void {
    this.loading.set(true);
    this.inventoryService
      .stock({
        search: this.searchTerm() || undefined,
        warehouseId: this.warehouseId() || undefined,
        lowStockOnly: this.lowStockOnly() || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortBy: this.sortBy() as 'productName' | 'quantity' | 'stockValue',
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
