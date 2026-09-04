import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { ADJUSTMENT_STATUSES, type AdjustmentStatus } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { DataTableCellDirective } from '../../../shared/components/data-table/data-table-cell.directive';
import {
  DataTableComponent,
  type DataTableColumn,
  type DataTablePageEvent,
} from '../../../shared/components/data-table/data-table.component';
import type { OpeningStockListRow } from '../models/stock-operations.models';
import { OpeningStockService } from '../services/stock-operations.service';

const STATUS_CLASS: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  POSTED: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
};

@Component({
  selector: 'app-opening-stock-list',
  imports: [DatePipe, MatButtonModule, MatIconModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent],
  templateUrl: './opening-stock-list.component.html',
})
export class OpeningStockListComponent {
  private readonly openingStockService = inject(OpeningStockService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  protected readonly statuses = ADJUSTMENT_STATUSES;

  protected readonly status = signal<AdjustmentStatus | ''>('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);

  protected readonly loading = signal(false);
  protected readonly rows = signal<OpeningStockListRow[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'openingNumber', label: 'Opening #' },
    { key: 'openingDate', label: 'Date' },
    { key: 'financialYear', label: 'Financial year' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'totalQuantity', label: 'Quantity' },
    { key: 'totalValue', label: 'Value' },
    { key: 'status', label: 'Status' },
  ];

  constructor() {
    this.load();
  }

  protected statusClass(status: string): string {
    return STATUS_CLASS[status] ?? STATUS_CLASS['DRAFT']!;
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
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

  protected onRowClick(row: OpeningStockListRow): void {
    void this.router.navigate(['/inventory/opening-stock', row.id]);
  }

  protected create(): void {
    void this.router.navigate(['/inventory/opening-stock', 'new']);
  }

  private load(): void {
    this.loading.set(true);
    this.openingStockService
      .list({ status: this.status() || undefined, page: this.page(), pageSize: this.pageSize() })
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
