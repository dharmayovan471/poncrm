import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router } from '@angular/router';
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
import { StatusChipComponent } from '../../../shared/components/status-chip/status-chip.component';
import type { GrnListRow } from '../models/purchase.models';
import { GrnService } from '../services/purchase.service';

@Component({
  selector: 'app-grn-list',
  imports: [
    DatePipe,
    MatButtonModule,
    MatIconModule,
    DataTableComponent,
    DataTableCellDirective,
    StatusChipComponent,
    BreadcrumbComponent,
  ],
  templateUrl: './grn-list.component.html',
})
export class GrnListComponent {
  private readonly grnService = inject(GrnService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  /** Set when arriving from a PO's "View receipts" link. */
  protected readonly purchaseOrderId = signal(this.route.snapshot.queryParamMap.get('purchaseOrderId') ?? '');

  protected readonly searchTerm = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<GrnListRow[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'grnNumber', label: 'GRN #', sortable: true },
    { key: 'grnDate', label: 'Date', sortable: true },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'poNumber', label: 'PO #' },
    { key: 'warehouseName', label: 'Warehouse' },
    { key: 'totalAcceptedQuantity', label: 'Accepted' },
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

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  protected clearPoFilter(): void {
    this.purchaseOrderId.set('');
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

  protected onRowClick(row: GrnListRow): void {
    void this.router.navigate(['/purchase/grns', row.id]);
  }

  protected createGrn(): void {
    void this.router.navigate(['/purchase/grns', 'new']);
  }

  private load(): void {
    this.loading.set(true);
    this.grnService
      .list({
        search: this.searchTerm() || undefined,
        purchaseOrderId: this.purchaseOrderId() || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortBy: this.sortBy() as 'grnNumber' | 'grnDate' | 'status' | 'createdAt',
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
