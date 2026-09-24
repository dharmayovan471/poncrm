import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { DataTableCellDirective } from '../../../shared/components/data-table/data-table-cell.directive';
import { DataTableComponent, type DataTableColumn, type DataTablePageEvent } from '../../../shared/components/data-table/data-table.component';
import type { Branch } from '../models/employee.models';
import { BranchService } from '../services/branch.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

@Component({
  selector: 'app-branch-list',
  imports: [FormsModule, MatButtonModule, MatIconModule, DataTableComponent, DataTableCellDirective, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './branch-list.component.html',
})
export class BranchListComponent {
  private readonly branchService = inject(BranchService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly searchTerm = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly rows = signal<Branch[]>([]);
  protected readonly total = signal(0);

  protected readonly addingBranch = signal(false);
  protected readonly editingBranchId = signal<string | null>(null);
  protected code = '';
  protected name = '';
  protected description = '';
  protected addressLine1 = '';
  protected city = '';
  protected state = '';
  protected postalCode = '';

  protected readonly columns: DataTableColumn[] = [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Branch' },
    { key: 'address', label: 'Location' },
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

  protected onPageChange(event: DataTablePageEvent): void {
    this.page.set(event.page);
    this.pageSize.set(event.pageSize);
    this.load();
  }

  protected startAdd(): void {
    this.addingBranch.set(true);
    this.editingBranchId.set(null);
    this.code = '';
    this.name = '';
    this.description = '';
    this.addressLine1 = '';
    this.city = '';
    this.state = '';
    this.postalCode = '';
  }

  protected startEdit(branch: Branch): void {
    this.addingBranch.set(true);
    this.editingBranchId.set(branch.id);
    this.code = branch.code;
    this.name = branch.name;
    this.description = branch.description ?? '';
    this.addressLine1 = branch.addressLine1 ?? '';
    this.city = branch.city ?? '';
    this.state = branch.state ?? '';
    this.postalCode = branch.postalCode ?? '';
  }

  protected save(): void {
    if (!this.code.trim() || !this.name.trim()) {
      this.toast.error('Branch code and name are required.');
      return;
    }
    const payload = {
      code: this.code.trim(),
      name: this.name.trim(),
      description: this.description.trim() || undefined,
      addressLine1: this.addressLine1.trim() || undefined,
      city: this.city.trim() || undefined,
      state: this.state.trim() || undefined,
      postalCode: this.postalCode.trim() || undefined,
      isActive: true,
    };
    const editingId = this.editingBranchId();
    this.busy.set(true);
    const request = editingId ? this.branchService.update(editingId, payload) : this.branchService.create(payload);

    request.subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Branch updated.' : `${res.data.name} added.`);
          this.addingBranch.set(false);
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected remove(branch: Branch): void {
    confirmDialog(this.dialog, {
      title: 'Delete branch',
      message: `Delete ${branch.name} (${branch.code})? Blocked if any employee is assigned to it.`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.branchService.delete(branch.id).subscribe({
        next: (res) => {
          if (res.success) { this.toast.success('Branch deleted.'); this.load(); }
          else this.toast.error(res.error.message);
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  private load(): void {
    this.loading.set(true);
    this.branchService.list({ search: this.searchTerm() || undefined, page: this.page(), pageSize: this.pageSize() }).subscribe({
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
