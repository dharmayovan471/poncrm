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
import type { Role } from '../models/role.models';
import { RoleService } from '../services/role.service';

@Component({
  selector: 'app-role-list',
  imports: [FormsModule, MatButtonModule, MatIconModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent],
  templateUrl: './role-list.component.html',
})
export class RoleListComponent {
  private readonly roleService = inject(RoleService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly searchTerm = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);

  protected readonly loading = signal(false);
  protected readonly rows = signal<Role[]>([]);
  protected readonly total = signal(0);

  protected readonly columns: DataTableColumn[] = [
    { key: 'name', label: 'Role' },
    { key: 'code', label: 'Code' },
    { key: 'permissionCount', label: 'Permissions' },
    { key: 'memberCount', label: 'Members' },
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

  protected label(role: Role): string {
    return role.isSystem ? `${role.name} (system)` : role.name;
  }

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  protected onPageChange(event: DataTablePageEvent): void {
    this.page.set(event.page);
    this.pageSize.set(event.pageSize);
    this.load();
  }

  protected onRowClick(row: Role): void {
    void this.router.navigate(['/settings/roles', row.id]);
  }

  protected create(): void {
    void this.router.navigate(['/settings/roles', 'new']);
  }

  private load(): void {
    this.loading.set(true);
    this.roleService.list({ search: this.searchTerm() || undefined, page: this.page(), pageSize: this.pageSize() }).subscribe({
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
