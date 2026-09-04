import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { PERMISSIONS, SEGMENT_SUBJECTS, type PermissionCode, type SegmentSubject } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { DataTableCellDirective } from '../../../shared/components/data-table/data-table-cell.directive';
import {
  DataTableComponent,
  type DataTableColumn,
  type DataTablePageEvent,
} from '../../../shared/components/data-table/data-table.component';
import type { Segment } from '../models/segment.models';
import { SegmentService } from '../services/segment.service';

@Component({
  selector: 'app-segment-list',
  imports: [FormsModule, MatButtonModule, MatIconModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent],
  templateUrl: './segment-list.component.html',
})
export class SegmentListComponent {
  private readonly segmentService = inject(SegmentService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);

  protected readonly subjects = SEGMENT_SUBJECTS;
  protected readonly subjectType = signal<SegmentSubject | ''>('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);

  protected readonly loading = signal(false);
  protected readonly rows = signal<Segment[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Segment' },
    { key: 'subjectType', label: 'Targets' },
    { key: 'filters', label: 'Filters' },
    { key: 'isActive', label: 'Status' },
  ];

  /** Presentation-only gating; the API enforces the same codes independently. */
  protected readonly P = PERMISSIONS;
  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }

  constructor() {
    this.load();
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  /** A readable count of what the segment actually narrows on. */
  protected filterCount(row: Segment): number {
    return Object.values(row.criteria ?? {}).filter(
      (v) => v !== undefined && v !== null && v !== '' && (!Array.isArray(v) || v.length > 0),
    ).length;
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

  protected onRowClick(row: Segment): void {
    void this.router.navigate(['/marketing/segments', row.id]);
  }

  protected create(): void {
    void this.router.navigate(['/marketing/segments', 'new']);
  }

  protected toRegister(): void {
    void this.router.navigate(['/marketing/opt-outs']);
  }

  private load(): void {
    this.loading.set(true);
    this.segmentService
      .list({ subjectType: this.subjectType() || undefined, page: this.page(), pageSize: this.pageSize() })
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
