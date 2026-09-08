import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  ContentChildren,
  EventEmitter,
  Input,
  Output,
  signal,
  type QueryList,
  type TemplateRef,
} from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSortModule, type Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';

import { BrandLoaderComponent } from '../brand-loader/brand-loader.component';
import { DataTableCellDirective } from './data-table-cell.directive';

export interface DataTableColumn {
  key: string;
  label: string;
  sortable?: boolean;
}

export interface DataTablePageEvent {
  page: number;
  pageSize: number;
}

export interface DataTableSortEvent {
  sortBy: string;
  sortDir: 'asc' | 'desc';
}

/**
 * Pragmatic, reusable Angular Material table: server-driven paging and
 * sorting (emits events, does not sort/paginate client-side), a loading
 * skeleton, an empty state, numbered pagination, optional row selection
 * (checkboxes), and per-column custom cell rendering via `appDataTableCell`
 * template projection (see `DataTableCellDirective` - row actions are just
 * another projected column, no special support needed for those).
 *
 * Not a generic library component - just reusable enough for lead-list
 * today and deal/quotation/campaign lists later.
 */
@Component({
  selector: 'app-data-table',
  imports: [
    NgTemplateOutlet,
    MatTableModule,
    MatSortModule,
    MatProgressBarModule,
    MatIconModule,
    MatCheckboxModule,
    BrandLoaderComponent,
  ],
  templateUrl: './data-table.component.html',
  styleUrl: './data-table.component.scss',
})
export class DataTableComponent<T = Record<string, unknown>> {
  @Input({ required: true }) columns: DataTableColumn[] = [];
  @Input() rows: T[] = [];
  @Input() loading = false;
  @Input() total = 0;
  @Input() page = 1;
  @Input() pageSize = 20;
  @Input() pageSizeOptions = [10, 20, 50, 100];
  @Input() emptyMessage = 'No records found.';
  @Input() emptyIcon = 'inbox';
  @Input() rowClickable = false;
  /** Enables a checkbox column + "select all". Rows are tracked by `row[idKey]`. */
  @Input() selectable = false;
  @Input() idKey = 'id';

  @Output() readonly pageChange = new EventEmitter<DataTablePageEvent>();
  @Output() readonly sortChange = new EventEmitter<DataTableSortEvent>();
  @Output() readonly rowClick = new EventEmitter<T>();
  @Output() readonly selectionChange = new EventEmitter<T[]>();

  @ContentChildren(DataTableCellDirective) cellTemplates?: QueryList<DataTableCellDirective>;

  protected readonly skeletonRows = [0, 1, 2, 3, 4];
  protected readonly selectedIds = signal<Set<unknown>>(new Set());

  protected get columnKeys(): string[] {
    const keys = this.columns.map((column) => column.key);
    return this.selectable ? ['__select', ...keys] : keys;
  }

  protected get totalPages(): number {
    return Math.max(1, Math.ceil(this.total / this.pageSize));
  }

  /** A compact page-number list with `null` gaps rendered as "...", e.g. [1, null, 4, 5, 6, null, 12]. */
  protected get pageNumbers(): (number | null)[] {
    const total = this.totalPages;
    const current = this.page;
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);

    const pages = new Set<number>([1, total, current, current - 1, current + 1]);
    const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);

    const result: (number | null)[] = [];
    let prev = 0;
    for (const p of sorted) {
      if (prev && p - prev > 1) result.push(null);
      result.push(p);
      prev = p;
    }
    return result;
  }

  protected readonly allOnPageSelected = computed(() => {
    const ids = this.selectedIds();
    return this.rows.length > 0 && this.rows.every((row) => ids.has(this.rowId(row)));
  });

  protected templateFor(key: string): TemplateRef<{ $implicit: T }> | null {
    const found = this.cellTemplates?.find((template) => template.column === key);
    return (found?.templateRef as TemplateRef<{ $implicit: T }> | undefined) ?? null;
  }

  protected cellValue(row: T, key: string): unknown {
    return (row as Record<string, unknown>)[key];
  }

  protected rowId(row: T): unknown {
    return (row as Record<string, unknown>)[this.idKey];
  }

  protected isSelected(row: T): boolean {
    return this.selectedIds().has(this.rowId(row));
  }

  protected toggleRow(row: T): void {
    const id = this.rowId(row);
    const next = new Set(this.selectedIds());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selectedIds.set(next);
    this.emitSelection();
  }

  protected toggleAllOnPage(): void {
    const next = new Set(this.selectedIds());
    if (this.allOnPageSelected()) {
      for (const row of this.rows) next.delete(this.rowId(row));
    } else {
      for (const row of this.rows) next.add(this.rowId(row));
    }
    this.selectedIds.set(next);
    this.emitSelection();
  }

  /** Public so a parent can clear selection via a template ref after a bulk action completes. */
  clearSelection(): void {
    this.selectedIds.set(new Set());
    this.emitSelection();
  }

  private emitSelection(): void {
    const ids = this.selectedIds();
    this.selectionChange.emit(this.rows.filter((row) => ids.has(this.rowId(row))));
  }

  protected onRowClick(row: T): void {
    if (this.rowClickable) {
      this.rowClick.emit(row);
    }
  }

  protected onSort(sort: Sort): void {
    if (!sort.direction) return;
    this.sortChange.emit({ sortBy: sort.active, sortDir: sort.direction });
  }

  protected goToPage(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.page) return;
    this.pageChange.emit({ page, pageSize: this.pageSize });
  }

  protected onPageSizeChange(event: Event): void {
    const pageSize = Number((event.target as HTMLSelectElement).value);
    this.pageChange.emit({ page: 1, pageSize });
  }
}
