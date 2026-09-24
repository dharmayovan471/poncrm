import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import type { Employee } from '../models/employee.models';
import { HrExitService } from '../services/exit.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

export interface ExitDialogData {
  employees: Employee[];
}

/**
 * Departments offered as a starting point, not a closed list — who has to sign
 * off before somebody leaves differs by company, and the list is editable
 * afterwards anyway.
 */
const SUGGESTED_DEPARTMENTS = ['IT', 'Finance', 'HR', 'Admin', 'Reporting Manager', 'Library', 'Stores'];

/**
 * Raises a resignation or a termination (spec §42).
 *
 * Nothing is settled here. The exit fixes the dates and the clearance list; the
 * money follows once the departments have signed off.
 */
@Component({
  selector: 'app-exit-dialog',
  imports: [FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './exit-dialog.component.html',
})
export class ExitDialogComponent {
  protected readonly data = inject<ExitDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<ExitDialogComponent, boolean>);
  private readonly service = inject(HrExitService);

  protected readonly suggestedDepartments = SUGGESTED_DEPARTMENTS;

  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly employeeId = signal(this.data.employees[0]?.id ?? '');
  protected readonly noticeDate = signal(new Date().toLocaleDateString('en-CA'));
  protected readonly lastWorkingDate = signal(new Date().toLocaleDateString('en-CA'));
  protected readonly noticeDaysRequired = signal(30);
  protected readonly noticeShortfallWaived = signal(false);
  protected readonly remarks = signal('');
  protected readonly departments = signal<string[]>(['IT', 'Finance', 'HR']);
  protected readonly newDepartment = signal('');

  /** Days actually worked between notice and the last day — what the shortfall is measured against. */
  protected readonly noticeDaysServed = computed(() => {
    const from = Date.parse(this.noticeDate());
    const to = Date.parse(this.lastWorkingDate());
    if (Number.isNaN(from) || Number.isNaN(to)) return 0;
    return Math.max(0, Math.round((to - from) / 86_400_000));
  });

  protected readonly shortfall = computed(() => Math.max(0, Number(this.noticeDaysRequired()) - this.noticeDaysServed()));

  protected readonly datesValid = computed(() => this.lastWorkingDate() >= this.noticeDate());

  protected readonly valid = computed(() => !!this.employeeId() && this.datesValid() && Number(this.noticeDaysRequired()) >= 0);

  protected employeeName(e: Employee): string {
    return `${e.employeeCode} — ${[e.firstName, e.lastName].filter(Boolean).join(' ')}`;
  }

  protected toggleDepartment(department: string): void {
    const current = this.departments();
    this.departments.set(
      current.includes(department) ? current.filter((d) => d !== department) : [...current, department],
    );
  }

  protected addDepartment(): void {
    const name = this.newDepartment().trim();
    if (!name || this.departments().includes(name)) return;
    this.departments.set([...this.departments(), name]);
    this.newDepartment.set('');
  }

  protected save(): void {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set(null);

    this.service
      .createExit({
        employeeId: this.employeeId(),
        noticeDate: this.noticeDate(),
        lastWorkingDate: this.lastWorkingDate(),
        noticeDaysRequired: Number(this.noticeDaysRequired()),
        noticeShortfallWaived: this.noticeShortfallWaived(),
        remarks: this.remarks().trim() || null,
        clearanceDepartments: this.departments(),
      })
      .subscribe({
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
