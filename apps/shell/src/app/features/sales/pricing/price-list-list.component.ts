import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router } from '@angular/router';
import { Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { DataTableCellDirective } from '../../../shared/components/data-table/data-table-cell.directive';
import {
  DataTableComponent,
  type DataTableColumn,
  type DataTablePageEvent,
} from '../../../shared/components/data-table/data-table.component';
import type { PriceListRow } from '../models/sales.models';
import { PriceListService } from '../services/sales.service';

@Component({
  selector: 'app-price-list-list',
  imports: [
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
    DataTableComponent,
    DataTableCellDirective,
    BreadcrumbComponent,
  ],
  templateUrl: './price-list-list.component.html',
})
export class PriceListListComponent {
  private readonly priceListService = inject(PriceListService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly searchTerm = signal('');
  protected readonly isActive = signal<'' | 'true' | 'false'>('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(25);

  protected readonly loading = signal(false);
  protected readonly rows = signal<PriceListRow[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Price List' },
    { key: 'validity', label: 'Valid' },
    { key: 'itemCount', label: 'Products' },
    { key: 'customerCount', label: 'Customers' },
    { key: 'isActive', label: 'Status' },
    { key: 'actions', label: '' },
  ];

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

  protected onRowClick(row: PriceListRow): void {
    void this.router.navigate(['/sales/price-lists', row.id]);
  }

  protected createPriceList(): void {
    void this.router.navigate(['/sales/price-lists', 'new']);
  }

  protected editPriceList(event: Event, row: PriceListRow): void {
    event.stopPropagation();
    void this.router.navigate(['/sales/price-lists', row.id, 'edit']);
  }

  protected deletePriceList(event: Event, row: PriceListRow): void {
    event.stopPropagation();

    // Naming the dependants in the prompt means the user reads the reason it
    // may fail before they confirm, rather than after.
    const dependants = row.customerCount
      ? `${row.customerCount} customer(s) are on this list and must be moved first. `
      : '';

    confirmDialog(this.dialog, {
      title: `Delete ${row.name}?`,
      message: `${dependants}Its ${row.itemCount} price(s) will be removed. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    })
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.priceListService.delete(row.id).subscribe({
          next: (res) => {
            if (res.success) {
              this.toast.success(res.data.message);
              this.load();
            } else {
              this.toast.error(res.error.message);
            }
          },
          error: (err: unknown) => this.toast.error(extractApiError(err).message),
        });
      });
  }

  /** "1 Jan 2026 — 31 Mar 2026", or "Always" where the list has no bounds. */
  protected validityLabel(row: PriceListRow): string {
    if (!row.validFrom && !row.validTo) return 'Always';
    const from = row.validFrom ? new Date(row.validFrom).toLocaleDateString() : 'Any time';
    const to = row.validTo ? new Date(row.validTo).toLocaleDateString() : 'onwards';
    return `${from} — ${to}`;
  }

  private load(): void {
    this.loading.set(true);
    this.priceListService
      .list({
        search: this.searchTerm() || undefined,
        isActive: this.isActive() === '' ? undefined : this.isActive() === 'true',
        page: this.page(),
        pageSize: this.pageSize(),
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
