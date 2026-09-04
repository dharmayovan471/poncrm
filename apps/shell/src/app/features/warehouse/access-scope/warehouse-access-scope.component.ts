import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { TenantUserService } from '../../settings/services/tenant-user.service';
import type { TenantUserListItem } from '../../settings/models/tenant-user.models';
import type { Warehouse } from '../../purchase/models/purchase.models';
import { WarehouseService } from '../../purchase/services/purchase.service';
import { WarehouseAccessScopeService } from '../services/warehouse-ops.service';

@Component({
  selector: 'app-warehouse-access-scope',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent],
  templateUrl: './warehouse-access-scope.component.html',
})
export class WarehouseAccessScopeComponent {
  private readonly userService = inject(TenantUserService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly scopeService = inject(WarehouseAccessScopeService);
  private readonly toast = inject(ToastService);

  protected readonly users = signal<TenantUserListItem[]>([]);
  protected readonly warehouses = signal<Warehouse[]>([]);
  protected readonly selectedUserId = signal('');
  protected readonly accessMode = signal<'ALL' | 'SPECIFIC'>('ALL');
  protected readonly selectedWarehouseIds = signal<Set<string>>(new Set());
  protected readonly loadingScope = signal(false);
  protected readonly saving = signal(false);

  constructor() {
    this.userService.list({ pageSize: 200 }).subscribe({
      next: (res) => {
        if (res.success) this.users.set(res.data.items);
      },
    });
    this.warehouseService.list({ pageSize: 200, isActive: true }).subscribe({
      next: (res) => {
        if (res.success) this.warehouses.set(res.data.items);
      },
    });
  }

  protected onUserChange(userId: string): void {
    this.selectedUserId.set(userId);
    if (!userId) return;
    this.loadingScope.set(true);
    this.scopeService.get(userId).subscribe({
      next: (res) => {
        this.loadingScope.set(false);
        if (res.success) {
          this.accessMode.set(res.data.warehouseAccessMode);
          this.selectedWarehouseIds.set(new Set(res.data.warehouseIds));
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.loadingScope.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected toggleWarehouse(id: string): void {
    this.selectedWarehouseIds.update((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  protected save(): void {
    const userId = this.selectedUserId();
    if (!userId) return;
    this.saving.set(true);
    this.scopeService
      .assign(userId, { warehouseAccessMode: this.accessMode(), warehouseIds: [...this.selectedWarehouseIds()] })
      .subscribe({
        next: (res) => {
          this.saving.set(false);
          if (res.success) {
            this.toast.success('Warehouse access updated.');
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }
}
