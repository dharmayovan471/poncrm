import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router } from '@angular/router';
import { SALES_INVOICE_STATUSES, type SalesInvoiceStatus } from '@pon/shared';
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
import {
  ListFiltersComponent,
  type FilterDef,
  type FilterOption,
  type FilterValues,
} from '../../../shared/components/list-filters/list-filters.component';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import { CustomerService } from '../../crm/services/customer.service';
import type { SalesInvoiceListRow } from '../models/sales.models';
import { SalesInvoiceService } from '../services/sales.service';

@Component({
  selector: 'app-invoice-list',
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
  templateUrl: './invoice-list.component.html',
})
export class InvoiceListComponent {
  private readonly invoiceService = inject(SalesInvoiceService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly customerService = inject(CustomerService);
  private readonly searchInput$ = new Subject<string>();

  /** Set when arriving from a Sale Order's "View invoices" link. */
  protected readonly saleOrderId = signal(this.route.snapshot.queryParamMap.get('saleOrderId') ?? '');

  protected readonly statuses = SALES_INVOICE_STATUSES;

  /** ALL | OUTSTANDING | OVERDUE — the balance views finance actually works from. */
  protected readonly balanceView = signal<'ALL' | 'OUTSTANDING' | 'OVERDUE'>('ALL');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<SalesInvoiceListRow[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'invoiceNumber', label: 'Invoice #', sortable: true, locked: true },
    { key: 'invoiceDate', label: 'Date', sortable: true },
    { key: 'customerName', label: 'Customer' },
    { key: 'orderNumber', label: 'Order #' },
    { key: 'invoiceTotal', label: 'Total', sortable: true, align: 'right' },
    { key: 'paidAmount', label: 'Paid', align: 'right' },
    { key: 'outstandingAmount', label: 'Outstanding', align: 'right' },
    { key: 'dueDate', label: 'Due', sortable: true },
    { key: 'status', label: 'Status', sortable: true },
  ];

  protected readonly customers = signal<FilterOption[]>([]);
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
    { key: 'dateFrom', label: 'From date', kind: 'date' },
    { key: 'dateTo', label: 'To date', kind: 'date' },
  ]);

  protected readonly emptyMessage = computed(() =>
    Object.entries(this.filterValues()).some(([, v]) => v) || this.balanceView() !== 'ALL'
      ? 'No invoices match these filters.'
      : 'No invoices yet. Raise one from a posted delivery.',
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

    this.customerService.list({ pageSize: 200 }).subscribe((res) => {
      if (res.success) this.customers.set(res.data.items.map((c) => ({ value: c.id, label: c.customerName })));
    });

    this.load();
  }

  protected isOverdue(row: SalesInvoiceListRow): boolean {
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

  protected onRowClick(row: SalesInvoiceListRow): void {
    void this.router.navigate(['/sales/invoices', row.id]);
  }

  protected createInvoice(): void {
    void this.router.navigate(['/sales/invoices', 'new']);
  }

  private load(): void {
    this.loading.set(true);
    const f = this.filterValues();
    const view = this.balanceView();
    this.invoiceService
      .list({
        search: f['search'] || undefined,
        status: (f['status'] as SalesInvoiceStatus) || undefined,
        customerId: f['customerId'] || undefined,
        dateFrom: f['dateFrom'] || undefined,
        dateTo: f['dateTo'] || undefined,
        saleOrderId: this.saleOrderId() || undefined,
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
