import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import type { ReportColumn, ReportFilterKey } from '@pon/shared';
import { Subject, debounceTime, forkJoin } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { Customer, CustomerDivision } from '../../crm/models/customer.models';
import { CustomerDivisionService, CustomerService } from '../../crm/services/customer.service';
import type { LookupRow, Product, Supplier, Warehouse } from '../../purchase/models/purchase.models';
import { LookupService, ProductService, SupplierService, WarehouseService } from '../../purchase/services/purchase.service';
import { ReportService, type ReportFilters, type ReportRunResult } from '../services/report.service';

type LoadState = 'loading' | 'ready' | 'error';

/** Windows offered on the slow-moving and dead-stock reports. */
const DAY_WINDOWS = [30, 60, 90, 180, 365];

/**
 * One viewer for every report. The server returns the report's own column and
 * filter definition alongside its rows, so adding a report is a backend-only
 * change — no new screen.
 */
@Component({
  selector: 'app-report-viewer',
  imports: [DatePipe, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './report-viewer.component.html',
  styleUrl: './report-viewer.component.scss',
})
export class ReportViewerComponent {
  private readonly reportService = inject(ReportService);
  private readonly supplierService = inject(SupplierService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly productService = inject(ProductService);
  private readonly lookupService = inject(LookupService);
  private readonly customerService = inject(CustomerService);
  private readonly divisionService = inject(CustomerDivisionService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly dayWindows = DAY_WINDOWS;

  protected readonly reportId = signal(this.route.snapshot.paramMap.get('reportId') ?? '');
  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly result = signal<ReportRunResult | null>(null);

  // Filter option sources, loaded once and reused across reports.
  protected readonly suppliers = signal<Supplier[]>([]);
  protected readonly warehouses = signal<Warehouse[]>([]);
  protected readonly products = signal<Product[]>([]);
  protected readonly categories = signal<LookupRow[]>([]);
  protected readonly customers = signal<Customer[]>([]);
  protected readonly divisionsForFilter = signal<CustomerDivision[]>([]);

  protected readonly filters = signal<ReportFilters>({ page: 1, pageSize: 50 });

  protected readonly definition = computed(() => this.result()?.definition ?? null);
  protected readonly columns = computed<ReportColumn[]>(() => this.definition()?.columns ?? []);
  protected readonly hasTotals = computed(() => this.columns().some((c) => c.total));

  protected readonly exportUrl = computed(() => this.reportService.exportUrl(this.reportId(), this.filters()));

  /** Human-readable summary of what is applied, shown above the table and in the print header. */
  protected readonly filterSummary = computed(() => {
    const f = this.filters();
    const parts: string[] = [];
    if (f.dateFrom || f.dateTo) parts.push(`Period: ${f.dateFrom || 'start'} to ${f.dateTo || 'today'}`);
    if (f.supplierId) parts.push(`Supplier: ${this.suppliers().find((s) => s.id === f.supplierId)?.supplierName ?? '—'}`);
    if (f.warehouseId) parts.push(`Warehouse: ${this.warehouses().find((w) => w.id === f.warehouseId)?.name ?? '—'}`);
    if (f.productId) parts.push(`Product: ${this.products().find((p) => p.id === f.productId)?.productName ?? '—'}`);
    if (f.productCategoryId) parts.push(`Category: ${this.categories().find((c) => c.id === f.productCategoryId)?.name ?? '—'}`);
    if (f.customerId) parts.push(`Customer: ${this.customers().find((c) => c.id === f.customerId)?.customerName ?? '—'}`);
    if (f.divisionId) parts.push(`Division: ${this.divisionsForFilter().find((d) => d.id === f.divisionId)?.divisionName ?? '—'}`);
    if (f.status) parts.push(`Status: ${String(f.status).replace(/_/g, ' ')}`);
    if (f.days) parts.push(`No movement for: ${f.days} days`);
    if (f.search) parts.push(`Search: "${f.search}"`);
    return parts.length ? parts.join(' · ') : 'No filters applied';
  });

  protected readonly generatedAt = new Date();

  constructor() {
    // Switching report from the menu re-runs on the same screen.
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = params.get('reportId') ?? '';
      if (id && id !== this.reportId()) {
        this.reportId.set(id);
        this.filters.set({ page: 1, pageSize: 50 });
        this.divisionsForFilter.set([]);
      }
      this.run();
    });

    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.setFilter('search', value || undefined);
    });

    this.loadFilterOptions();
  }

  private loadFilterOptions(): void {
    forkJoin({
      suppliers: this.supplierService.list({ pageSize: 100 }),
      warehouses: this.warehouseService.list({ pageSize: 100 }),
      products: this.productService.list({ pageSize: 100 }),
      categories: this.lookupService.list('product-categories', { pageSize: 100 }),
      customers: this.customerService.list({ pageSize: 200 }),
    }).subscribe({
      next: ({ suppliers, warehouses, products, categories, customers }) => {
        if (suppliers.success) this.suppliers.set(suppliers.data.items);
        if (warehouses.success) this.warehouses.set(warehouses.data.items);
        if (products.success) this.products.set(products.data.items);
        if (categories.success) this.categories.set(categories.data.items);
        if (customers.success) this.customers.set(customers.data.items);
      },
      // Filter dropdowns are a convenience — the report still runs unfiltered.
      error: () => undefined,
    });
  }

  protected onCustomerFilterChanged(customerId: string): void {
    this.divisionsForFilter.set([]);
    if (!customerId) {
      this.setFilter('customerId', undefined);
      this.setFilter('divisionId', undefined);
      return;
    }
    this.divisionService.list({ customerId, isActive: true, pageSize: 200 }).subscribe({
      next: (res) => { if (res.success) this.divisionsForFilter.set(res.data.items); },
      error: () => undefined,
    });
    this.filters.update((current) => ({ ...current, customerId, divisionId: undefined, page: 1 }));
    this.run();
  }

  protected supports(filter: ReportFilterKey | 'days'): boolean {
    const def = this.definition();
    if (!def) return false;
    if (filter === 'days') return def.id === 'slow-moving-stock' || def.id === 'dead-stock';
    return def.filters.includes(filter);
  }

  protected filterValue(key: string): string {
    const value = this.filters()[key as keyof ReportFilters];
    return value === undefined ? '' : String(value);
  }

  protected setFilter(key: string, value: string | number | undefined): void {
    this.filters.update((current) => ({ ...current, [key]: value === '' ? undefined : value, page: 1 }));
    this.run();
  }

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  protected resetFilters(): void {
    this.filters.set({ page: 1, pageSize: 50 });
    this.divisionsForFilter.set([]);
    this.run();
  }

  protected goToPage(page: number): void {
    this.filters.update((current) => ({ ...current, page }));
    this.run();
  }

  protected print(): void {
    window.print();
  }

  protected run(): void {
    this.state.set('loading');
    this.reportService.run(this.reportId(), this.filters()).subscribe({
      next: (res) => {
        if (res.success) {
          this.result.set(res.data);
          this.state.set('ready');
        } else {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  /** Formats a cell by the column's declared type. */
  protected cell(row: Record<string, unknown>, column: ReportColumn): string {
    const value = row[column.key];
    if (value === null || value === undefined || value === '') return '—';
    switch (column.type) {
      case 'money':
      case 'number':
        return String(value);
      case 'status':
      case 'badge':
        return String(value).replace(/_/g, ' ');
      default:
        return String(value);
    }
  }

  protected isNumeric(column: ReportColumn): boolean {
    return column.type === 'money' || column.type === 'number';
  }

  protected isDate(column: ReportColumn): boolean {
    return column.type === 'date';
  }

  protected isBadge(column: ReportColumn): boolean {
    return column.type === 'status' || column.type === 'badge';
  }

  protected totalFor(column: ReportColumn): string {
    if (!column.total) return '';
    const value = this.result()?.totals?.[column.key];
    return value === undefined ? '' : String(Math.round(value * 100) / 100);
  }

  protected backToReports(): void {
    void this.router.navigate(['/reports']);
  }
}
