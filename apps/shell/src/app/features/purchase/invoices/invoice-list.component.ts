import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { INVOICE_STATUSES, type InvoiceStatus } from '@pon/shared';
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
import type { InvoiceListRow } from '../models/invoice.models';
import { PurchaseInvoiceService } from '../services/invoice.service';

const STATUS_CLASS: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  RECEIVED: 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  VERIFIED: 'bg-purple-50 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  PARTIALLY_PAID: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  PAID: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  CANCELLED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};

@Component({
  selector: 'app-invoice-list',
  imports: [DatePipe, MatButtonModule, MatIconModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent],
  templateUrl: './invoice-list.component.html',
})
export class InvoiceListComponent {
  private readonly invoiceService = inject(PurchaseInvoiceService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly statuses = INVOICE_STATUSES;

  protected readonly searchTerm = signal('');
  protected readonly status = signal<InvoiceStatus | ''>('');
  /** ALL | OUTSTANDING | OVERDUE — the balance views finance actually works from. */
  protected readonly balanceView = signal<'ALL' | 'OUTSTANDING' | 'OVERDUE'>('ALL');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<InvoiceListRow[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'invoiceNumber', label: 'Invoice #', sortable: true },
    { key: 'invoiceDate', label: 'Date', sortable: true },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'reference', label: 'PO / GRN' },
    { key: 'invoiceTotal', label: 'Total', sortable: true },
    { key: 'paidAmount', label: 'Paid' },
    { key: 'outstandingAmount', label: 'Outstanding' },
    { key: 'dueDate', label: 'Due', sortable: true },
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

  protected isOverdue(row: InvoiceListRow): boolean {
    if (!row.dueDate || Number(row.outstandingAmount) <= 0) return false;
    if (row.status === 'CANCELLED' || row.status === 'DRAFT') return false;
    return row.dueDate < new Date().toISOString().slice(0, 10);
  }

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  protected onFilterChange(): void {
    this.page.set(1);
    this.load();
  }

  protected setBalanceView(view: 'ALL' | 'OUTSTANDING' | 'OVERDUE'): void {
    this.balanceView.set(view);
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

  protected onRowClick(row: InvoiceListRow): void {
    void this.router.navigate(['/purchase/invoices', row.id]);
  }

  protected createInvoice(): void {
    void this.router.navigate(['/purchase/invoices', 'new']);
  }

  private load(): void {
    this.loading.set(true);
    const view = this.balanceView();
    this.invoiceService
      .list({
        search: this.searchTerm() || undefined,
        status: this.status() || undefined,
        outstandingOnly: view === 'OUTSTANDING' || undefined,
        overdueOnly: view === 'OVERDUE' || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortBy: this.sortBy() as 'invoiceNumber' | 'invoiceDate' | 'dueDate' | 'invoiceTotal' | 'status' | 'createdAt',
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
