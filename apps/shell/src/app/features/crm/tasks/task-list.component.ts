import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import { PERMISSIONS, TASK_PRIORITIES, TASK_STATUSES, type PermissionCode, type TaskPriority, type TaskStatus } from '@pon/shared';
import { Subject, debounceTime } from 'rxjs';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { TenantUserListItem } from '../../settings/models/tenant-user.models';
import { TenantUserService } from '../../settings/services/tenant-user.service';
import type { CrmTask } from '../models/task.models';
import { TaskService } from '../services/task.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type QuickFilter = 'all' | 'today' | 'overdue' | 'upcoming';

const QUICK_FILTERS: Array<{ code: QuickFilter; label: string }> = [
  { code: 'all', label: 'All' },
  { code: 'today', label: 'Today' },
  { code: 'overdue', label: 'Overdue' },
  { code: 'upcoming', label: 'Upcoming' },
];

@Component({
  selector: 'app-task-list',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './task-list.component.html',
})
export class TaskListComponent {
  private readonly taskService = inject(TaskService);
  private readonly userService = inject(TenantUserService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput$ = new Subject<string>();

  protected readonly priorities = TASK_PRIORITIES;
  protected readonly statuses = TASK_STATUSES;
  protected readonly quickFilters = QUICK_FILTERS;

  protected readonly quickFilter = signal<QuickFilter>('all');
  protected readonly status = signal<TaskStatus | ''>('');
  protected readonly priority = signal<TaskPriority | ''>('');
  protected readonly searchTerm = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);

  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly rows = signal<CrmTask[]>([]);
  protected readonly total = signal(0);

  protected readonly users = signal<TenantUserListItem[]>([]);

  protected readonly showCreate = signal(false);
  protected readonly newTitle = signal('');
  protected readonly newDescription = signal('');
  protected readonly newDueDate = signal(new Date().toISOString().slice(0, 10));
  protected readonly newDueTime = signal('');
  protected readonly newPriority = signal<TaskPriority>('MEDIUM');
  protected readonly newAssignedTo = signal('');

  protected readonly cancellingId = signal<string | null>(null);
  protected readonly cancelReason = signal('');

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

    if (this.can(PERMISSIONS.USER_VIEW)) {
      this.userService.list({ pageSize: 100, isActive: true }).subscribe({
        next: (res) => { if (res.success) this.users.set(res.data.items); },
        error: () => undefined,
      });
    }

    this.load();
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  protected day(iso: string | null | undefined): string {
    return iso ? iso.slice(0, 10) : '—';
  }

  protected isOverdue(task: CrmTask): boolean {
    return task.status === 'PENDING' && task.dueDate < new Date().toISOString().slice(0, 10);
  }

  protected priorityClass(priority: TaskPriority): string {
    return (
      {
        URGENT: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
        HIGH: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
        MEDIUM: 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
        LOW: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
      }[priority]
    );
  }

  protected statusClass(status: TaskStatus): string {
    return (
      {
        PENDING: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
        IN_PROGRESS: 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
        COMPLETED: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
        CANCELLED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
      }[status]
    );
  }

  protected setQuickFilter(filter: QuickFilter): void {
    this.quickFilter.set(filter);
    this.page.set(1);
    this.load();
  }

  protected onSearchInput(value: string): void {
    this.searchInput$.next(value);
  }

  protected onFilterChange(): void {
    this.page.set(1);
    this.load();
  }

  protected onPageChange(page: number, pageSize: number): void {
    this.page.set(page);
    this.pageSize.set(pageSize);
    this.load();
  }

  protected openRelated(task: CrmTask): void {
    if (task.leadId) void this.router.navigate(['/leads', task.leadId]);
    else if (task.opportunityId) void this.router.navigate(['/crm/opportunities', task.opportunityId]);
    else if (task.customerId) void this.router.navigate(['/crm/customers', task.customerId]);
  }

  protected toggleCreate(): void {
    this.showCreate.set(!this.showCreate());
  }

  protected createTask(): void {
    if (!this.newTitle().trim()) {
      this.toast.error('Give the task a title.');
      return;
    }
    this.busy.set(true);
    this.taskService
      .create({
        title: this.newTitle(),
        description: this.newDescription() || undefined,
        dueDate: this.newDueDate(),
        dueTime: this.newDueTime() || undefined,
        priority: this.newPriority(),
        assignedTo: this.newAssignedTo() || undefined,
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.toast.success('Task created.');
            this.showCreate.set(false);
            this.newTitle.set('');
            this.newDescription.set('');
            this.newDueDate.set(new Date().toISOString().slice(0, 10));
            this.newDueTime.set('');
            this.newPriority.set('MEDIUM');
            this.newAssignedTo.set('');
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

  protected complete(task: CrmTask): void {
    this.taskService.complete(task.id).subscribe({
      next: (res) => {
        if (res.success) { this.toast.success('Task completed.'); this.load(); }
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected openCancel(task: CrmTask): void {
    this.cancellingId.set(task.id);
    this.cancelReason.set('');
  }

  protected submitCancel(): void {
    const id = this.cancellingId();
    if (!id) return;
    if (!this.cancelReason().trim()) {
      this.toast.error('A reason is required.');
      return;
    }
    this.taskService.cancel(id, { cancelledReason: this.cancelReason() }).subscribe({
      next: (res) => {
        if (res.success) { this.toast.success('Task cancelled.'); this.cancellingId.set(null); this.load(); }
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected remove(task: CrmTask): void {
    this.taskService.delete(task.id).subscribe({
      next: (res) => {
        if (res.success) { this.toast.success('Task deleted.'); this.load(); }
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  private load(): void {
    this.loading.set(true);
    this.taskService
      .list({
        filter: this.quickFilter(),
        status: this.status() || undefined,
        priority: this.priority() || undefined,
        search: this.searchTerm() || undefined,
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
