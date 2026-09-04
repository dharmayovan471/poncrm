import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { ADJUSTMENT_STATUSES, ADJUSTMENT_TYPES, type AdjustmentStatus, type AdjustmentType } from '@pon/shared';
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
import type { AdjustmentListRow } from '../models/stock-operations.models';
import { StockAdjustmentService } from '../services/stock-operations.service';

const STATUS_CLASS: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  PENDING_APPROVAL: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  APPROVED: 'bg-purple-50 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  POSTED: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  REJECTED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  CANCELLED: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
};

@Component({
  selector: 'app-adjustment-list',
  imports: [DatePipe, MatButtonModule, MatIconModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent],
  templateUrl: './adjustment-list.component.html',
})
export class AdjustmentListComponent {
  private readonly adjustmentService = inject(StockAdjustmentService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly statuses = ADJUSTMENT_STATUSES;
  protected readonly types = ADJUSTMENT_TYPES;

  protected readonly searchTerm = signal('');
  protected readonly status = signal<AdjustmentStatus | ''>('');
  protected readonly adjustmentType = signal<AdjustmentType | ''>('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<AdjustmentListRow[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'adjustmentNumber', label: 'Adjustment #', sortable: true },
    { key: 'adjustmentDate', label: 'Date', sortable: true },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'adjustmentType', label: 'Type' },
    { key: 'reason', label: 'Reason' },
    { key: 'totalQuantity', label: 'Qty' },
    { key: 'totalValue', label: 'Value' },
    { key: 'status', label: 'Status', sortable: true },
  ];

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.page.set(1);
      this.load();
    });
    this.load();
  }

  protected statusClass(status: string): string {
    return STATUS_CLASS[status] ?? STATUS_CLASS['DRAFT']!;
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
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

  protected onRowClick(row: AdjustmentListRow): void {
    void this.router.navigate(['/inventory/adjustments', row.id]);
  }

  protected create(): void {
    void this.router.navigate(['/inventory/adjustments', 'new']);
  }

  private load(): void {
    this.loading.set(true);
    this.adjustmentService
      .list({
        search: this.searchTerm() || undefined,
        status: this.status() || undefined,
        adjustmentType: this.adjustmentType() || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortBy: this.sortBy() as 'adjustmentNumber' | 'adjustmentDate' | 'status' | 'createdAt',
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
