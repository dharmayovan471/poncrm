import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { EMPLOYEE_MOVEMENT_TYPE_LABELS, PERMISSIONS, type EmployeeMovementType } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { MasterRow } from '../../settings/setup-master/models/setup-master.models';
import { MasterRegistryService } from '../../settings/setup-master/services/master-registry.service';
import type { Branch, Employee } from '../models/employee.models';
import type { EmployeeMovement } from '../models/employee-movement.models';
import { BranchService } from '../services/branch.service';
import { EmployeeService } from '../services/employee.service';
import { EmployeeMovementService } from '../services/employee-movement.service';
import { MovementDialogComponent, type MovementDialogData } from './movement-dialog.component';

type LoadState = 'loading' | 'ready' | 'error';

/**
 * Promotions, transfers, grade and department changes — one running list,
 * each row showing what changed (spec's Employee Movement).
 *
 * Recording a movement here updates the employee's live record immediately;
 * this screen is the history of that, not a queue of pending changes.
 */
@Component({
  selector: 'app-movement-list',
  imports: [BreadcrumbComponent, DatePipe, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './movement-list.component.html',
})
export class MovementListComponent {
  private readonly service = inject(EmployeeMovementService);
  private readonly employeeService = inject(EmployeeService);
  private readonly branchService = inject(BranchService);
  private readonly masterService = inject(MasterRegistryService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(PermissionService);

  protected readonly movementTypeLabel = (t: EmployeeMovementType) => EMPLOYEE_MOVEMENT_TYPE_LABELS[t];
  protected readonly canManage = computed(() => this.permissions.has(PERMISSIONS.EMPLOYEE_MOVEMENT_MANAGE));

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly movements = signal<EmployeeMovement[]>([]);

  private readonly employees = signal<Employee[]>([]);
  private readonly designations = signal<MasterRow[]>([]);
  private readonly grades = signal<MasterRow[]>([]);
  private readonly departments = signal<MasterRow[]>([]);
  private readonly branches = signal<Branch[]>([]);

  constructor() {
    this.load();
    this.loadDialogOptions();
  }

  protected load(): void {
    this.state.set('loading');
    this.service.list({ pageSize: 100 }).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.movements.set(res.data.items);
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  /** Loaded once, up front, so opening the dialog is instant rather than waiting on four more requests. */
  private loadDialogOptions(): void {
    const active = { pageSize: 100, isActive: true };
    this.employeeService.list({ pageSize: 200 }).subscribe({
      next: (r) => { if (r.success) this.employees.set(r.data.items); },
      error: () => undefined,
    });
    this.masterService.list('designations', active).subscribe({
      next: (r) => { if (r.success) this.designations.set(r.data.items); },
      error: () => undefined,
    });
    this.masterService.list('grades', active).subscribe({
      next: (r) => { if (r.success) this.grades.set(r.data.items); },
      error: () => undefined,
    });
    this.masterService.list('departments', active).subscribe({
      next: (r) => { if (r.success) this.departments.set(r.data.items); },
      error: () => undefined,
    });
    this.branchService.list(active).subscribe({
      next: (r) => { if (r.success) this.branches.set(r.data.items); },
      error: () => undefined,
    });
  }

  protected nameOf(m: { employeeFirstName: string; employeeLastName: string | null }): string {
    return [m.employeeFirstName, m.employeeLastName].filter(Boolean).join(' ');
  }

  protected managerName(first: string | null, last: string | null): string | null {
    if (!first) return null;
    return [first, last].filter(Boolean).join(' ');
  }

  protected openDialog(): void {
    const data: MovementDialogData = {
      employees: this.employees(),
      designations: this.designations(),
      grades: this.grades(),
      departments: this.departments(),
      branches: this.branches(),
    };
    this.dialog
      .open(MovementDialogComponent, { data, width: '640px', maxWidth: '96vw', autoFocus: false })
      .afterClosed()
      .subscribe((saved?: EmployeeMovement) => {
        if (!saved) return;
        this.toast.success(`${saved.documentNumber} recorded.`);
        this.load();
      });
  }
}
