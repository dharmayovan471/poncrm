import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { SALES_QUOTATION_STATUSES, type SalesQuotationStatus } from '@pon/shared';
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
import type { SalesQuotationListRow } from '../models/sales.models';
import { SalesQuotationService } from '../services/sales.service';

@Component({
  selector: 'app-quotation-list',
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
  templateUrl: './quotation-list.component.html',
})
export class QuotationListComponent {
  private readonly quotationService = inject(SalesQuotationService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly customerService = inject(CustomerService);
  private readonly searchInput$ = new Subject<string>();

  protected readonly statuses = SALES_QUOTATION_STATUSES;
  protected readonly status = signal<SalesQuotationStatus | ''>('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<SalesQuotationListRow[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'quotationNumber', label: 'Quotation #', sortable: true, locked: true },
    { key: 'quotationDate', label: 'Date', sortable: true },
    { key: 'customerName', label: 'Customer' },
    { key: 'validUntil', label: 'Valid Until' },
    { key: 'grandTotal', label: 'Total', sortable: true , align: 'right' },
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
    Object.entries(this.filterValues()).some(([, v]) => v)
      ? 'Nothing matches these filters.'
      : 'No quotations yet. Raise one for a customer.',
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

  protected onRowClick(row: SalesQuotationListRow): void {
    void this.router.navigate(['/sales/quotations', row.id]);
  }

  protected createQuotation(): void {
    void this.router.navigate(['/sales/quotations', 'new']);
  }

  private load(): void {
    const f = this.filterValues();
    this.loading.set(true);
    this.quotationService
      .list({
        search: f['search'] || undefined,

        status: (f['status'] as SalesQuotationStatus) || undefined,

        customerId: f['customerId'] || undefined,

        dateFrom: f['dateFrom'] || undefined,

        dateTo: f['dateTo'] || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortBy: this.sortBy() as 'quotationNumber' | 'quotationDate' | 'grandTotal' | 'status' | 'createdAt',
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
