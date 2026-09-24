import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import type { MasterRow } from '../../settings/setup-master/models/setup-master.models';
import type { LeavePolicy, LeaveType } from '../models/leave.models';
import { LeaveService } from '../services/leave.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface LeavePolicyDialogData {
  /** Null when creating. */
  policy: LeavePolicy | null;
  leaveTypes: LeaveType[];
  employeeCategories: MasterRow[];
  grades: MasterRow[];
}

/**
 * Which leave types apply to which employee category/grade (spec §16).
 *
 * Eligibility only — a leave type's own quota/accrual/carry-forward rules
 * stay on the Leave Type itself, never duplicated or overridden here. Leaving
 * both Employee Category and Grade blank makes this a universal policy: every
 * employee who is not covered by a more specific policy falls under it.
 */
@Component({
  selector: 'app-leave-policy-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './leave-policy-dialog.component.html',
})
export class LeavePolicyDialogComponent {
  protected readonly data = inject<LeavePolicyDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<LeavePolicyDialogComponent, boolean>);
  private readonly service = inject(LeaveService);

  private readonly existing = this.data.policy;
  protected readonly leaveTypes = this.data.leaveTypes;
  protected readonly employeeCategories = this.data.employeeCategories;
  protected readonly grades = this.data.grades;

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly name = signal(this.existing?.name ?? '');
  protected readonly description = signal(this.existing?.description ?? '');
  protected readonly employeeCategoryId = signal(this.existing?.employeeCategoryId ?? '');
  protected readonly gradeId = signal(this.existing?.gradeId ?? '');
  protected readonly isActive = signal(this.existing?.isActive ?? true);
  protected readonly selectedLeaveTypeIds = signal<Set<string>>(new Set(this.existing?.leaveTypes.map((t) => t.leaveTypeId) ?? []));

  protected toggleLeaveType(leaveTypeId: string): void {
    this.selectedLeaveTypeIds.update((set) => {
      const next = new Set(set);
      if (next.has(leaveTypeId)) next.delete(leaveTypeId);
      else next.add(leaveTypeId);
      return next;
    });
  }

  protected save(): void {
    if (!this.name().trim() || this.selectedLeaveTypeIds().size === 0 || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    const body = {
      name: this.name().trim(),
      description: this.description().trim() || null,
      employeeCategoryId: this.employeeCategoryId() || null,
      gradeId: this.gradeId() || null,
      isActive: this.isActive(),
      leaveTypeIds: [...this.selectedLeaveTypeIds()],
    };

    const request = this.existing ? this.service.updatePolicy(this.existing.id, body) : this.service.createPolicy(body);
    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          return;
        }
        this.dialogRef.close(true);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.errorMessage.set(extractApiError(err).message);
      },
    });
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}
