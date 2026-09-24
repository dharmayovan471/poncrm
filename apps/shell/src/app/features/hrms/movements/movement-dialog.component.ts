import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { EMPLOYEE_MOVEMENT_TYPES, EMPLOYEE_MOVEMENT_TYPE_LABELS, type EmployeeMovementType } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import type { MasterRow } from '../../settings/setup-master/models/setup-master.models';
import type { Branch, Employee } from '../models/employee.models';
import type { EmployeeMovement } from '../models/employee-movement.models';
import { EmployeeMovementService } from '../services/employee-movement.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface MovementDialogData {
  employees: Employee[];
  designations: MasterRow[];
  grades: MasterRow[];
  departments: MasterRow[];
  branches: Branch[];
  /** Pre-selects the subject when opened from an employee's own detail page; free to change from a company-wide list. */
  employeeId?: string;
}

const TODAY = new Date().toISOString().slice(0, 10);

/**
 * Records a promotion, transfer, grade or department change (spec's Employee
 * Movement). The employee's designation/grade/department/branch/reporting
 * manager are updated immediately — see `createEmployeeMovement` — so this
 * dialog is deliberately upfront that it is not a scheduled, future-dated
 * change.
 */
@Component({
  selector: 'app-movement-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './movement-dialog.component.html',
})
export class MovementDialogComponent {
  protected readonly data = inject<MovementDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<MovementDialogComponent, EmployeeMovement>);
  private readonly service = inject(EmployeeMovementService);

  protected readonly movementTypes = EMPLOYEE_MOVEMENT_TYPES;
  protected readonly movementTypeLabel = (t: EmployeeMovementType) => EMPLOYEE_MOVEMENT_TYPE_LABELS[t];

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly employeeId = signal(this.data.employeeId ?? '');
  protected readonly movementType = signal<EmployeeMovementType>('PROMOTION');
  protected readonly effectiveDate = signal(TODAY);
  protected readonly toDesignationId = signal('');
  protected readonly toGradeId = signal('');
  protected readonly toDepartmentId = signal('');
  protected readonly toBranchId = signal('');
  protected readonly toReportingManagerId = signal('');
  protected readonly remarks = signal('');

  protected readonly selectedEmployee = computed(() => this.data.employees.find((e) => e.id === this.employeeId()) ?? null);

  /** An employee cannot report to themselves — the same rule the backend enforces. */
  protected readonly managerOptions = computed(() => this.data.employees.filter((e) => e.id !== this.employeeId()));

  protected readonly hasAnyChange = computed(
    () => !!(this.toDesignationId() || this.toGradeId() || this.toDepartmentId() || this.toBranchId() || this.toReportingManagerId()),
  );

  protected readonly valid = computed(() => !!this.employeeId() && !!this.effectiveDate() && this.hasAnyChange());

  protected nameOf(e: { firstName: string; lastName: string | null; employeeCode: string }): string {
    return `${[e.firstName, e.lastName].filter(Boolean).join(' ')} (${e.employeeCode})`;
  }

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    this.service
      .create({
        employeeId: this.employeeId(),
        movementType: this.movementType(),
        effectiveDate: this.effectiveDate(),
        toDesignationId: this.toDesignationId() || undefined,
        toGradeId: this.toGradeId() || undefined,
        toDepartmentId: this.toDepartmentId() || undefined,
        toBranchId: this.toBranchId() || undefined,
        toReportingManagerId: this.toReportingManagerId() || undefined,
        remarks: this.remarks().trim() || undefined,
      })
      .subscribe({
        next: (res) => {
          this.saving.set(false);
          if (!res.success) {
            this.errorMessage.set(res.error.message);
            return;
          }
          this.dialogRef.close(res.data);
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.errorMessage.set(extractApiError(err).message);
        },
      });
  }

  protected cancel(): void {
    this.dialogRef.close(undefined);
  }
}
