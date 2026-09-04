import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { Router } from '@angular/router';
import { REQUISITION_PRIORITIES, REQUISITION_STATUSES, type RequisitionPriority, type RequisitionStatus } from '@pon/shared';
import { Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { promptDialog } from '../../../shared/components/prompt-dialog/prompt-dialog.component';
import { DataTableCellDirective } from '../../../shared/components/data-table/data-table-cell.directive';
import {
  DataTableComponent,
  type DataTableColumn,
  type DataTablePageEvent,
  type DataTableSortEvent,
} from '../../../shared/components/data-table/data-table.component';
import type { RequisitionListRow } from '../models/procurement.models';
import { RequisitionService } from '../services/procurement.service';

const PRIORITY_CLASS: Record<RequisitionPriority, string> = {
  LOW: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  NORMAL: 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  HIGH: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  URGENT: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};

const STATUS_CLASS: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  PENDING_APPROVAL: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  APPROVED: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  REJECTED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  CONVERTED_TO_RFQ: 'bg-purple-50 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  CONVERTED_TO_PO: 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  CANCELLED: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
};

@Component({
  selector: 'app-requisition-list',
  imports: [
    DatePipe,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    DataTableComponent,
    DataTableCellDirective,
    BreadcrumbComponent,
  ],
  templateUrl: './requisition-list.component.html',
})
export class RequisitionListComponent {
  private readonly requisitionService = inject(RequisitionService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly statuses = REQUISITION_STATUSES;
  protected readonly priorities = REQUISITION_PRIORITIES;

  protected readonly searchTerm = signal('');
  protected readonly status = signal<RequisitionStatus | ''>('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly sortBy = signal('createdAt');
  protected readonly sortDir = signal<'asc' | 'desc'>('desc');

  protected readonly loading = signal(false);
  protected readonly rows = signal<RequisitionListRow[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'prNumber', label: 'Requisition #', sortable: true },
    { key: 'prDate', label: 'Date', sortable: true },
    { key: 'priority', label: 'Priority' },
    { key: 'requiredDate', label: 'Required by' },
    { key: 'estimatedValue', label: 'Est. value' },
    { key: 'status', label: 'Status', sortable: true },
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

  protected priorityClass(priority: RequisitionPriority): string {
    return PRIORITY_CLASS[priority] ?? PRIORITY_CLASS.NORMAL;
  }

  protected statusClass(status: string): string {
    return STATUS_CLASS[status] ?? STATUS_CLASS['DRAFT']!;
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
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

  protected onRowClick(row: RequisitionListRow): void {
    void this.router.navigate(['/purchase/requisitions', row.id]);
  }

  protected createRequisition(): void {
    void this.router.navigate(['/purchase/requisitions', 'new']);
  }

  protected submit(row: RequisitionListRow, event: Event): void {
    event.stopPropagation();
    this.requisitionService.submit(row.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.toast.success('Submitted for approval.');
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected decide(row: RequisitionListRow, decision: 'APPROVED' | 'REJECTED', event: Event): void {
    event.stopPropagation();
    promptDialog(this.dialog, {
      title: decision === 'APPROVED' ? 'Approve requisition' : 'Reject requisition',
      label: 'Comments',
      confirmLabel: decision === 'APPROVED' ? 'Approve' : 'Reject',
      required: decision === 'REJECTED',
    }).subscribe((comments) => {
      if (comments === null) return;
      this.requisitionService.decide(row.id, { decision, comments: comments || undefined }).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success(decision === 'APPROVED' ? 'Requisition approved.' : 'Requisition rejected.');
            this.load();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /** Approved requisitions are the starting point for sourcing. */
  protected raiseRfq(row: RequisitionListRow, event: Event): void {
    event.stopPropagation();
    void this.router.navigate(['/purchase/rfqs', 'new'], { queryParams: { requisitionId: row.id } });
  }

  private load(): void {
    this.loading.set(true);
    this.requisitionService
      .list({
        search: this.searchTerm() || undefined,
        status: this.status() || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortBy: this.sortBy() as 'prNumber' | 'prDate' | 'status' | 'createdAt',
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