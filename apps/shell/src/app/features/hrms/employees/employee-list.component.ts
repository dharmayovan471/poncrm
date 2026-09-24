import { DatePipe } from '@angular/common';
import { CdkDrag, CdkDragDrop, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, debounceTime } from 'rxjs';
import { PERMISSIONS, type EmployeeGender, type EmploymentBehaviour } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { PermissionService } from '../../../core/auth/permission.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { DataTableCellDirective } from '../../../shared/components/data-table/data-table-cell.directive';
import {
  DataTableComponent,
  type DataTableColumn,
  type DataTablePageEvent,
  type DataTableSortEvent,
} from '../../../shared/components/data-table/data-table.component';
import { EmployeeSearchComponent } from '../../../shared/components/employee-search/employee-search.component';
import type { MasterRow } from '../../settings/setup-master/models/setup-master.models';
import { MasterRegistryService } from '../../settings/setup-master/services/master-registry.service';
import type { Branch, Employee } from '../models/employee.models';
import { BranchService } from '../services/branch.service';
import { EmployeeService } from '../services/employee.service';

const BEHAVIOUR_CLASS: Record<string, string> = {
  PROBATION: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  ACTIVE: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  NOTICE: 'bg-orange-50 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
  EXITED: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  INACTIVE: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};

const GENDER_OPTIONS: Array<{ value: EmployeeGender; label: string }> = [
  { value: 'MALE', label: 'Male' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'OTHER', label: 'Other' },
  { value: 'PREFER_NOT_TO_SAY', label: 'Prefer not to say' },
];

interface FilterChip {
  key:
    | 'departmentId' | 'designationId' | 'branchId' | 'gradeId' | 'employeeTypeId' | 'employeeCategoryId'
    | 'employmentStatusId' | 'gender' | 'reportingManagerId' | 'joiningDateRange';
  label: string;
}

/** Employee Register: server-side filtered/sorted/paginated register (cards on mobile), column customization, bulk actions, CSV export. */
@Component({
  selector: 'app-employee-list',
  imports: [
    DatePipe,
    FormsModule,
    CdkDropList,
    CdkDrag,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    DataTableComponent,
    DataTableCellDirective,
    BreadcrumbComponent,
    EmployeeSearchComponent,
  ],
  templateUrl: './employee-list.component.html',
})
export class EmployeeListComponent {
  private readonly employeeService = inject(EmployeeService);
  private readonly masterService = inject(MasterRegistryService);
  private readonly branchService = inject(BranchService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly permissions = inject(PermissionService);
  protected readonly P = PERMISSIONS;
  protected readonly genderOptions = GENDER_OPTIONS;

  protected readonly departments = signal<MasterRow[]>([]);
  protected readonly designations = signal<MasterRow[]>([]);
  protected readonly branches = signal<Branch[]>([]);
  protected readonly grades = signal<MasterRow[]>([]);
  protected readonly employeeTypes = signal<MasterRow[]>([]);
  protected readonly employeeCategories = signal<MasterRow[]>([]);
  protected readonly employmentStatuses = signal<MasterRow[]>([]);

  protected readonly searchTerm = signal('');
  protected readonly departmentId = signal('');
  protected readonly designationId = signal('');
  protected readonly branchId = signal('');
  protected readonly gradeId = signal('');
  protected readonly employeeTypeId = signal('');
  protected readonly employeeCategoryId = signal('');
  protected readonly employmentStatusId = signal('');
  protected readonly gender = signal<EmployeeGender | ''>('');
  protected readonly reportingManagerId = signal('');
  protected readonly selectedManager = signal<Employee | null>(null);
  protected readonly joiningDateFrom = signal('');
  protected readonly joiningDateTo = signal('');
  protected readonly behaviourFilter = signal<EmploymentBehaviour | ''>('');

  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<Employee[]>([]);
  protected readonly total = signal(0);

  protected readonly selectedRows = signal<Employee[]>([]);

  protected readonly showAdvancedFilters = signal(false);
  protected readonly showColumnsPanel = signal(false);

  /** The reorderable/hideable "data" columns — order here is the "Reset Columns" order. `actions` is structural, always shown, always last. */
  private static readonly DEFAULT_COLUMNS: DataTableColumn[] = [
    { key: 'employeeCode', label: 'Employee ID' },
    { key: 'name', label: 'Employee', sortable: true },
    { key: 'departmentName', label: 'Department' },
    { key: 'designationName', label: 'Designation' },
    { key: 'branchName', label: 'Branch' },
    { key: 'gradeName', label: 'Grade' },
    { key: 'joiningDate', label: 'Joined', sortable: true },
    { key: 'status', label: 'Status' },
    { key: 'contact', label: 'Contact' },
  ];
  private static readonly ACTION_COLUMNS: DataTableColumn[] = [{ key: 'actions', label: '' }];
  /** Persisted per-browser, matching the Lead List's own column-prefs pattern (no backend "user preference" storage exists anywhere in this app). */
  private static readonly COLUMN_PREFS_KEY = 'pon.employees.list.columns.v1';
  protected readonly hiddenColumnKeys = signal<Set<string>>(new Set());
  protected readonly columnOrder = signal<string[]>(EmployeeListComponent.DEFAULT_COLUMNS.map((c) => c.key));

  protected readonly columns = computed<DataTableColumn[]>(() => {
    const byKey = new Map(EmployeeListComponent.DEFAULT_COLUMNS.map((c) => [c.key, c]));
    const hidden = this.hiddenColumnKeys();
    const data = this.columnOrder()
      .map((key) => byKey.get(key))
      .filter((c): c is DataTableColumn => !!c && !hidden.has(c.key));
    return [...data, ...EmployeeListComponent.ACTION_COLUMNS];
  });

  private readonly currentFilters = computed(() => ({
    search: this.searchTerm() || undefined,
    departmentId: this.departmentId() || undefined,
    designationId: this.designationId() || undefined,
    branchId: this.branchId() || undefined,
    gradeId: this.gradeId() || undefined,
    employeeTypeId: this.employeeTypeId() || undefined,
    employeeCategoryId: this.employeeCategoryId() || undefined,
    employmentStatusId: this.employmentStatusId() || undefined,
    gender: this.gender() || undefined,
    reportingManagerId: this.reportingManagerId() || undefined,
    joiningDateFrom: this.joiningDateFrom() || undefined,
    joiningDateTo: this.joiningDateTo() || undefined,
    employmentBehaviour: this.behaviourFilter() || undefined,
  }));

  protected readonly exportUrl = computed(() => this.employeeService.exportUrl(this.currentFilters()));
  protected readonly bulkExportUrl = computed(() => this.employeeService.exportUrl(this.currentFilters(), this.selectedRows().map((r) => r.id)));

  protected readonly activeChips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    if (this.departmentId()) chips.push({ key: 'departmentId', label: `Department: ${this.departments().find((d) => d.id === this.departmentId())?.name ?? '…'}` });
    if (this.designationId()) chips.push({ key: 'designationId', label: `Designation: ${this.designations().find((d) => d.id === this.designationId())?.name ?? '…'}` });
    if (this.branchId()) chips.push({ key: 'branchId', label: `Branch: ${this.branches().find((b) => b.id === this.branchId())?.name ?? '…'}` });
    if (this.gradeId()) chips.push({ key: 'gradeId', label: `Grade: ${this.grades().find((g) => g.id === this.gradeId())?.name ?? '…'}` });
    if (this.employeeTypeId()) chips.push({ key: 'employeeTypeId', label: `Type: ${this.employeeTypes().find((t) => t.id === this.employeeTypeId())?.name ?? '…'}` });
    if (this.employeeCategoryId()) chips.push({ key: 'employeeCategoryId', label: `Category: ${this.employeeCategories().find((c) => c.id === this.employeeCategoryId())?.name ?? '…'}` });
    if (this.employmentStatusId()) chips.push({ key: 'employmentStatusId', label: `Status: ${this.employmentStatuses().find((s) => s.id === this.employmentStatusId())?.name ?? '…'}` });
    if (this.gender()) chips.push({ key: 'gender', label: `Gender: ${this.genderOptions.find((g) => g.value === this.gender())?.label ?? this.gender()}` });
    if (this.reportingManagerId()) chips.push({ key: 'reportingManagerId', label: `Manager: ${this.selectedManager()?.displayName ?? this.selectedManager()?.firstName ?? '…'}` });
    if (this.joiningDateFrom() || this.joiningDateTo()) chips.push({ key: 'joiningDateRange', label: `DOJ: ${this.joiningDateFrom() || '…'} to ${this.joiningDateTo() || '…'}` });
    return chips;
  });

  protected readonly hasActiveFilters = computed(() => this.activeChips().length > 0 || !!this.behaviourFilter());

  constructor() {
    this.loadColumnPrefs();
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.page.set(1);
      this.load();
    });
    this.loadMasters();
    this.applyKpiDeepLink();
    this.load();
  }

  /**
   * A `?kpi=` deep link from the HR Dashboard's KPI cards — same pattern as
   * the Lead List's `applyKpiFilter`. Only "active" narrows to anything real
   * today; "total" (and any other value) is the unfiltered register, which is
   * already what loads without a link.
   */
  private applyKpiDeepLink(): void {
    const kpi = this.route.snapshot.queryParamMap.get('kpi');
    if (kpi === 'active') this.behaviourFilter.set('ACTIVE');
  }

  protected behaviourClass(behaviour: string | null | undefined): string {
    return BEHAVIOUR_CLASS[behaviour ?? ''] ?? BEHAVIOUR_CLASS['INACTIVE']!;
  }

  private loadMasters(): void {
    const active = { pageSize: 200, isActive: true };
    this.masterService.list('departments', active).subscribe({ next: (r) => { if (r.success) this.departments.set(r.data.items); }, error: () => undefined });
    this.masterService.list('designations', active).subscribe({ next: (r) => { if (r.success) this.designations.set(r.data.items); }, error: () => undefined });
    this.branchService.list(active).subscribe({ next: (r) => { if (r.success) this.branches.set(r.data.items); }, error: () => undefined });
    this.masterService.list('grades', active).subscribe({ next: (r) => { if (r.success) this.grades.set(r.data.items); }, error: () => undefined });
    this.masterService.list('employee-types', active).subscribe({ next: (r) => { if (r.success) this.employeeTypes.set(r.data.items); }, error: () => undefined });
    this.masterService.list('employee-categories', active).subscribe({ next: (r) => { if (r.success) this.employeeCategories.set(r.data.items); }, error: () => undefined });
    this.masterService.list('employment-statuses', active).subscribe({ next: (r) => { if (r.success) this.employmentStatuses.set(r.data.items); }, error: () => undefined });
  }

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  protected onFilterChange(): void {
    this.page.set(1);
    this.load();
  }

  protected onManagerFilterChanged(employee: Employee | null): void {
    this.selectedManager.set(employee);
    this.reportingManagerId.set(employee?.id ?? '');
    this.onFilterChange();
  }

  protected removeChip(chip: FilterChip): void {
    switch (chip.key) {
      case 'departmentId': this.departmentId.set(''); break;
      case 'designationId': this.designationId.set(''); break;
      case 'branchId': this.branchId.set(''); break;
      case 'gradeId': this.gradeId.set(''); break;
      case 'employeeTypeId': this.employeeTypeId.set(''); break;
      case 'employeeCategoryId': this.employeeCategoryId.set(''); break;
      case 'employmentStatusId': this.employmentStatusId.set(''); break;
      case 'gender': this.gender.set(''); break;
      case 'reportingManagerId': this.reportingManagerId.set(''); this.selectedManager.set(null); break;
      case 'joiningDateRange': this.joiningDateFrom.set(''); this.joiningDateTo.set(''); break;
    }
    this.page.set(1);
    this.load();
  }

  protected clearAllFilters(): void {
    this.departmentId.set('');
    this.designationId.set('');
    this.branchId.set('');
    this.gradeId.set('');
    this.employeeTypeId.set('');
    this.employeeCategoryId.set('');
    this.employmentStatusId.set('');
    this.gender.set('');
    this.reportingManagerId.set('');
    this.selectedManager.set(null);
    this.joiningDateFrom.set('');
    this.joiningDateTo.set('');
    this.behaviourFilter.set('');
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

  protected refresh(): void {
    this.load();
  }

  protected onRowClick(row: Employee): void {
    void this.router.navigate(['/hrms/employees', row.id]);
  }

  protected viewSalary(row: Employee, event: Event): void {
    event.stopPropagation();
    void this.router.navigate(['/hrms/payroll/employee-salary', row.id]);
  }

  protected create(): void {
    void this.router.navigate(['/hrms/employees', 'new']);
  }

  /* ---------------------------- Bulk actions ---------------------------- */

  protected readonly bulkActionBusy = signal(false);

  private runBulkPatch(patch: Record<string, unknown>, successMessage: string): void {
    const ids = this.selectedRows().map((r) => r.id);
    if (ids.length === 0) return;
    this.bulkActionBusy.set(true);
    this.employeeService.bulkUpdate({ ids, patch }).subscribe({
      next: (res) => {
        this.bulkActionBusy.set(false);
        if (res.success) {
          const { updated, failed } = res.data;
          if (failed > 0) this.toast.error(`${updated} updated, ${failed} failed.`);
          else this.toast.success(successMessage.replace('{n}', String(updated)));
          this.selectedRows.set([]);
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.bulkActionBusy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected bulkAssignDepartment(departmentId: string): void {
    this.runBulkPatch({ departmentId }, '{n} employee(s) reassigned.');
  }
  protected bulkAssignManager(reportingManagerId: string): void {
    this.runBulkPatch({ reportingManagerId }, '{n} employee(s) reassigned.');
  }
  protected bulkChangeStatus(employmentStatusId: string): void {
    this.runBulkPatch({ employmentStatusId }, '{n} employee(s) updated.');
  }

  protected deleteEmployee(employee: Employee, event: Event): void {
    event.stopPropagation();
    confirmDialog(this.dialog, {
      title: 'Delete employee',
      message: `Delete "${employee.displayName ?? employee.firstName}" (${employee.employeeCode})? This cannot be undone.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.employeeService.delete(employee.id).subscribe({
        next: (res) => {
          if (res.success) { this.toast.success('Employee deleted.'); this.load(); }
          else this.toast.error(res.error.message);
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /* ---------------------------- Columns panel ---------------------------- */

  protected toggleColumnsPanel(): void {
    this.showColumnsPanel.update((v) => !v);
  }
  protected columnLabel(key: string): string {
    return EmployeeListComponent.DEFAULT_COLUMNS.find((c) => c.key === key)?.label ?? key;
  }
  protected get orderedDataColumnKeys(): string[] {
    return this.columnOrder();
  }
  protected isColumnVisible(key: string): boolean {
    return !this.hiddenColumnKeys().has(key);
  }
  protected toggleColumnVisibility(key: string): void {
    this.hiddenColumnKeys.update((set) => {
      const next = new Set(set);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    this.saveColumnPrefs();
  }
  protected onColumnsDrop(event: CdkDragDrop<string[]>): void {
    const order = [...this.columnOrder()];
    moveItemInArray(order, event.previousIndex, event.currentIndex);
    this.columnOrder.set(order);
    this.saveColumnPrefs();
  }
  protected resetColumns(): void {
    this.columnOrder.set(EmployeeListComponent.DEFAULT_COLUMNS.map((c) => c.key));
    this.hiddenColumnKeys.set(new Set());
    this.saveColumnPrefs();
  }
  private saveColumnPrefs(): void {
    try {
      localStorage.setItem(EmployeeListComponent.COLUMN_PREFS_KEY, JSON.stringify({ order: this.columnOrder(), hidden: [...this.hiddenColumnKeys()] }));
    } catch {
      // A full/unavailable localStorage should never block the page.
    }
  }
  private loadColumnPrefs(): void {
    try {
      const raw = localStorage.getItem(EmployeeListComponent.COLUMN_PREFS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { order?: string[]; hidden?: string[] };
      const validKeys = new Set(EmployeeListComponent.DEFAULT_COLUMNS.map((c) => c.key));
      const order = (parsed.order ?? []).filter((k) => validKeys.has(k));
      for (const key of validKeys) if (!order.includes(key)) order.push(key);
      this.columnOrder.set(order);
      this.hiddenColumnKeys.set(new Set((parsed.hidden ?? []).filter((k) => validKeys.has(k))));
    } catch {
      // Malformed/foreign localStorage content — fall back to defaults rather than breaking the page.
    }
  }

  private load(): void {
    this.loading.set(true);
    this.employeeService
      .list({
        ...this.currentFilters(),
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
