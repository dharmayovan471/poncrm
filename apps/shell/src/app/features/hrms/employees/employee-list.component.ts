import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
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
import type { MasterRow } from '../../settings/setup-master/models/setup-master.models';
import { MasterRegistryService } from '../../settings/setup-master/services/master-registry.service';
import type { Employee } from '../models/employee.models';
import { EmployeeService } from '../services/employee.service';

const BEHAVIOUR_CLASS: Record<string, string> = {
  PROBATION: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  ACTIVE: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  NOTICE: 'bg-orange-50 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
  EXITED: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  INACTIVE: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};

@Component({
  selector: 'app-employee-list',
  imports: [DatePipe, FormsModule, MatButtonModule, MatIconModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent],
  templateUrl: './employee-list.component.html',
})
export class EmployeeListComponent {
  private readonly employeeService = inject(EmployeeService);
  private readonly masterService = inject(MasterRegistryService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly departments = signal<MasterRow[]>([]);
  protected readonly designations = signal<MasterRow[]>([]);

  protected readonly searchTerm = signal('');
  protected readonly departmentId = signal('');
  protected readonly designationId = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<Employee[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'employeeCode', label: 'Employee ID' },
    { key: 'name', label: 'Employee', sortable: true },
    { key: 'departmentName', label: 'Department' },
    { key: 'designationName', label: 'Designation' },
    { key: 'branchName', label: 'Branch' },
    { key: 'joiningDate', label: 'Joined', sortable: true },
    { key: 'status', label: 'Status' },
    { key: 'contact', label: 'Contact' },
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

  protected behaviourClass(behaviour: string | null | undefined): string {
    return BEHAVIOUR_CLASS[behaviour ?? ''] ?? BEHAVIOUR_CLASS['INACTIVE']!;
  }

  private loadMasters(): void {
    const active = { pageSize: 100, isActive: true };
    this.masterService.list('departments', active).subscribe({
      next: (res) => { if (res.success) this.departments.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('designations', active).subscribe({
      next: (res) => { if (res.success) this.designations.set(res.data.items); },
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

  protected onRowClick(row: Employee): void {
    void this.router.navigate(['/hrms/employees', row.id]);
  }

  protected create(): void {
    void this.router.navigate(['/hrms/employees', 'new']);
  }

  private load(): void {
    this.loading.set(true);
    this.employeeService
      .list({
        search: this.searchTerm() || undefined,
        departmentId: this.departmentId() || undefined,
        designationId: this.designationId() || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortBy: this.sortBy() as 'displayName' | 'employeeCode' | 'joiningDate' | 'createdAt',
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
