import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { PERMISSIONS, type PermissionCode } from '@pon/shared';
import { Subject, debounceTime } from 'rxjs';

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
import type { TenantUserListItem } from '../models/tenant-user.models';
import { TenantUserService } from '../services/tenant-user.service';

@Component({
  selector: 'app-user-list',
  imports: [FormsModule, MatButtonModule, MatIconModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent],
  templateUrl: './user-list.component.html',
})
export class UserListComponent {
  private readonly userService = inject(TenantUserService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly searchTerm = signal('');
  protected readonly isActiveFilter = signal<'true' | 'false' | ''>('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);

  protected readonly loading = signal(false);
  protected readonly rows = signal<TenantUserListItem[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'name', label: 'User' },
    { key: 'roleNames', label: 'Roles' },
    { key: 'status', label: 'Status' },
    { key: 'lastLoginAt', label: 'Last Login' },
  ];

  protected readonly P = PERMISSIONS;
  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }

  constructor() {
    this.searchInput$.pipe(debounceTime(350), takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      this.searchTerm.set(value);
      this.page.set(1);
      this.load();
    });
    this.load();
  }

  protected day(value: string | null | undefined): string {
    return value ? value.slice(0, 10) : 'Never';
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

  protected onRowClick(row: TenantUserListItem): void {
    void this.router.navigate(['/settings/users', row.id]);
  }

  protected create(): void {
    void this.router.navigate(['/settings/users', 'new']);
  }

  private load(): void {
    this.loading.set(true);
    this.userService
      .list({
        search: this.searchTerm() || undefined,
        isActive: this.isActiveFilter() === '' ? undefined : this.isActiveFilter() === 'true',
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
