import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { CUSTOMER_STATUSES, type CustomerStatus } from '@pon/shared';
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
import type { CrmMasterRow } from '../models/crm-master.models';
import type { Customer } from '../models/customer.models';
import { CrmMasterService } from '../services/crm-master.service';
import { CustomerService } from '../services/customer.service';

const STATUS_CLASS: Record<string, string> = {
  ACTIVE: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  INACTIVE: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  BLOCKED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};

@Component({
  selector: 'app-customer-list',
  imports: [FormsModule, MatButtonModule, MatIconModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent],
  templateUrl: './customer-list.component.html',
})
export class CustomerListComponent {
  private readonly customerService = inject(CustomerService);
  private readonly masterService = inject(CrmMasterService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly statuses = CUSTOMER_STATUSES;
  protected readonly customerTypes = signal<CrmMasterRow[]>([]);
  protected readonly territories = signal<CrmMasterRow[]>([]);

  protected readonly searchTerm = signal('');
  protected readonly status = signal<CustomerStatus | ''>('');
  protected readonly customerTypeId = signal('');
  protected readonly territoryId = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<Customer[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'customerCode', label: 'Customer No.' },
    { key: 'shortCode', label: 'Short Code' },
    { key: 'customerName', label: 'Customer Name', sortable: true },
    { key: 'customerTypeName', label: 'Type' },
    { key: 'industryName', label: 'Industry' },
    { key: 'contact', label: 'Contact' },
    { key: 'contactCount', label: 'People' },
    { key: 'creditLimit', label: 'Credit limit' },
    { key: 'status', label: 'Status', sortable: true },
  ];

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.page.set(1);
      this.load();
    });
    this.loadMasters();
    this.load();
  }

  protected statusClass(status: string): string {
    return STATUS_CLASS[status] ?? STATUS_CLASS['INACTIVE']!;
  }

  private loadMasters(): void {
    const active = { pageSize: 200, isActive: true, sortBy: 'sortOrder' as const, sortDir: 'asc' as const };
    this.masterService.list('customer-types', active).subscribe({
      next: (res) => { if (res.success) this.customerTypes.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('territories', active).subscribe({
      next: (res) => { if (res.success) this.territories.set(res.data.items); },
      error: () => undefined,
    });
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

  protected onRowClick(row: Customer): void {
    void this.router.navigate(['/crm/customers', row.id]);
  }

  protected create(): void {
    void this.router.navigate(['/crm/customers', 'new']);
  }

  private load(): void {
    this.loading.set(true);
    this.customerService
      .list({
        search: this.searchTerm() || undefined,
        status: this.status() || undefined,
        customerTypeId: this.customerTypeId() || undefined,
        territoryId: this.territoryId() || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortBy: this.sortBy() as 'customerName' | 'customerCode' | 'createdAt' | 'status',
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
