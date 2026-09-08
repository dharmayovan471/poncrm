import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { Subject, debounceTime } from 'rxjs';


import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import {
  DataTableCellDirective,
} from '../../../shared/components/data-table/data-table-cell.directive';
import {
  DataTableComponent,
  type DataTableColumn,
  type DataTablePageEvent,
  type DataTableSortEvent,
} from '../../../shared/components/data-table/data-table.component';
import { CrmMasterService } from '../../crm/services/crm-master.service';
import type { CrmMasterRow } from '../../crm/models/crm-master.models';
import type { Lead } from '../../leads/models/lead.models';
import type { LeadListFilters } from '../../leads/services/lead.service';
import { LeadReportsService } from './lead-reports.service';

/** Filterable leads report table, hitting `/api/tenant/reports/leads`, with a CSV export link that carries the current filters. */
@Component({
  selector: 'app-lead-reports',
  imports: [
    CurrencyPipe,
    DatePipe,
    MatIconModule,
    BreadcrumbComponent,
    DataTableComponent,
    DataTableCellDirective,
  ],
  templateUrl: './lead-reports.component.html',
  styleUrl: './lead-reports.component.scss',
})
export class LeadReportsComponent {
  /** Active rows only — a retired status is not offered as a filter. */
  private loadMasters(): void {
    const active = { pageSize: 200, isActive: true, sortBy: 'sortOrder' as const, sortDir: 'asc' as const };
    this.masterService.list('lead-statuses', active).subscribe({
      next: (res) => { if (res.success) this.leadStatuses.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('lead-temperatures', active).subscribe({
      next: (res) => { if (res.success) this.leadTemperatures.set(res.data.items); },
      error: () => undefined,
    });
    this.masterService.list('lead-sources', active).subscribe({
      next: (res) => { if (res.success) this.leadSources.set(res.data.items); },
      error: () => undefined,
    });
  }

  private readonly reportsService = inject(LeadReportsService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  private readonly masterService = inject(CrmMasterService);

  // Report filters are driven by the tenant's masters, so a custom status is
  // reportable the moment it is created.
  protected readonly leadStatuses = signal<CrmMasterRow[]>([]);
  protected readonly leadTemperatures = signal<CrmMasterRow[]>([]);
  protected readonly leadSources = signal<CrmMasterRow[]>([]);

  protected readonly searchTerm = signal('');
  protected readonly leadStatusId = signal('');
  protected readonly leadTemperatureId = signal('');
  protected readonly leadSourceId = signal('');
  protected readonly dateFrom = signal('');
  protected readonly dateTo = signal('');

  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<Lead[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'leadNumber', label: 'Lead #' },
    { key: 'leadName', label: 'Name', sortable: true },
    { key: 'companyName', label: 'Company' },
    { key: 'statusName', label: 'Status', sortable: false },
    { key: 'temperatureName', label: 'Temperature', sortable: false },
    { key: 'sourceName', label: 'Source' },
    { key: 'expectedValue', label: 'Expected value' },
    { key: 'expectedClosingDate', label: 'Closing date', sortable: true },
  ];

  protected readonly currentFilters = computed<LeadListFilters>(() => ({
    search: this.searchTerm() || undefined,
    leadStatusId: this.leadStatusId() || undefined,
    leadTemperatureId: this.leadTemperatureId() || undefined,
    leadSourceId: this.leadSourceId() || undefined,
    dateFrom: this.dateFrom() || undefined,
    dateTo: this.dateTo() || undefined,
  }));

  protected readonly exportUrl = computed(() => this.reportsService.exportUrl(this.currentFilters()));

  /** Drives the "Clear" button — hidden until there is actually something to clear. */
  protected readonly hasFilters = computed(() =>
    Boolean(this.searchTerm() || this.leadStatusId() || this.leadTemperatureId() || this.leadSourceId() || this.dateFrom() || this.dateTo()),
  );

  protected clearFilters(): void {
    this.searchTerm.set('');
    this.leadStatusId.set('');
    this.leadTemperatureId.set('');
    this.leadSourceId.set('');
    this.dateFrom.set('');
    this.dateTo.set('');
    this.page.set(1);
    this.load();
  }

  /** Browser print — the report screens share one print stylesheet, so this needs no extra plumbing. */
  protected print(): void {
    window.print();
  }

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.page.set(1);
      this.load();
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

  private load(): void {
    this.loading.set(true);

    const filters: LeadListFilters = {
      ...this.currentFilters(),
      page: this.page(),
      pageSize: this.pageSize(),
      sortBy: this.sortBy() as LeadListFilters['sortBy'],
      sortDir: this.sortDir(),
    };

    this.reportsService.list(filters).subscribe({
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
