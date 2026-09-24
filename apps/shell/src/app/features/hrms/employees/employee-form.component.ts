import { Component, EventEmitter, Input, OnChanges, Output, type SimpleChanges, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import type { MasterRow } from '../../settings/setup-master/models/setup-master.models';
import { MasterRegistryService } from '../../settings/setup-master/services/master-registry.service';
import type { Branch, Employee } from '../models/employee.models';
import { BranchService } from '../services/branch.service';
import { EmployeeService } from '../services/employee.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

/** Single form used both to create an employee (`/hrms/employees/new`) and to edit one in place (embedded in the detail's Overview tab). */
@Component({
  selector: 'app-employee-form',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, AutoCapitalizeDirective],
  templateUrl: './employee-form.component.html',
})
export class EmployeeFormComponent implements OnChanges {
  @Input() mode: 'create' | 'edit' = 'create';
  @Input() employee: Employee | null = null;

  @Output() readonly saved = new EventEmitter<Employee>();
  @Output() readonly cancelled = new EventEmitter<void>();

  private readonly employeeService = inject(EmployeeService);
  private readonly branchService = inject(BranchService);
  private readonly masterService = inject(MasterRegistryService);
  private readonly toast = inject(ToastService);

  protected readonly saving = signal(false);

  protected readonly departments = signal<MasterRow[]>([]);
  protected readonly designations = signal<MasterRow[]>([]);
  protected readonly grades = signal<MasterRow[]>([]);
  protected readonly branches = signal<Branch[]>([]);
  protected readonly employeeTypes = signal<MasterRow[]>([]);
  protected readonly employeeCategories = signal<MasterRow[]>([]);
  protected readonly employmentStatuses = signal<MasterRow[]>([]);
  protected readonly joiningTypes = signal<MasterRow[]>([]);

  // Personal
  protected firstName = '';
  protected middleName = '';
  protected lastName = '';
  protected fatherName = '';
  protected mobile = '';
  protected panNumber = '';
  protected uanNumber = '';
  protected esicNumber = '';
  protected aadhaarNumber = '';
  protected personalEmail = '';
  protected officialEmail = '';
  protected dateOfBirth = '';
  protected weeklyOff = '';

  // Employment / organization
  protected departmentId = '';
  protected designationId = '';
  protected gradeId = '';
  protected branchId = '';
  protected employeeTypeId = '';
  protected employeeCategoryId = '';
  protected employmentStatusId = '';
  protected joiningTypeId = '';
  protected joiningDate = '';

  constructor() {
    this.loadMasters();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['employee'] && this.employee) {
      const e = this.employee;
      this.firstName = e.firstName;
      this.middleName = e.middleName ?? '';
      this.lastName = e.lastName ?? '';
      this.fatherName = e.fatherName ?? '';
      this.mobile = e.mobile ?? '';
      this.panNumber = e.panNumber ?? '';
      this.uanNumber = e.uanNumber ?? '';
      this.esicNumber = e.esicNumber ?? '';
      // Never prefilled from the masked value the API returns — an unchanged field is sent as `undefined` (see save()), so the real number on file is left alone unless the user retypes it.
      this.aadhaarNumber = '';
      this.personalEmail = e.personalEmail ?? '';
      this.officialEmail = e.officialEmail ?? '';
      this.dateOfBirth = e.dateOfBirth ?? '';
      this.weeklyOff = e.weeklyOff ?? '';
      this.departmentId = e.departmentId ?? '';
      this.designationId = e.designationId ?? '';
      this.gradeId = e.gradeId ?? '';
      this.branchId = e.branchId ?? '';
      this.employeeTypeId = e.employeeTypeId ?? '';
      this.employeeCategoryId = e.employeeCategoryId ?? '';
      this.employmentStatusId = e.employmentStatusId ?? '';
      this.joiningTypeId = e.joiningTypeId ?? '';
      this.joiningDate = e.joiningDate;
    }
  }

  private loadMasters(): void {
    const active = { pageSize: 100, isActive: true };
    this.masterService.list('departments', active).subscribe({ next: (r) => { if (r.success) this.departments.set(r.data.items); }, error: () => undefined });
    this.masterService.list('designations', active).subscribe({ next: (r) => { if (r.success) this.designations.set(r.data.items); }, error: () => undefined });
    this.masterService.list('grades', active).subscribe({ next: (r) => { if (r.success) this.grades.set(r.data.items); }, error: () => undefined });
    this.masterService.list('employee-types', active).subscribe({ next: (r) => { if (r.success) this.employeeTypes.set(r.data.items); }, error: () => undefined });
    this.masterService.list('employee-categories', active).subscribe({ next: (r) => { if (r.success) this.employeeCategories.set(r.data.items); }, error: () => undefined });
    this.masterService.list('employment-statuses', active).subscribe({ next: (r) => { if (r.success) this.employmentStatuses.set(r.data.items); }, error: () => undefined });
    this.masterService.list('joining-types', active).subscribe({ next: (r) => { if (r.success) this.joiningTypes.set(r.data.items); }, error: () => undefined });
    this.branchService.list(active).subscribe({ next: (r) => { if (r.success) this.branches.set(r.data.items); }, error: () => undefined });
  }

  protected save(): void {
    if (!this.firstName.trim()) {
      this.toast.error('First name is required.');
      return;
    }
    if (!this.joiningDate) {
      this.toast.error('Joining date is required.');
      return;
    }

    const payload = {
      firstName: this.firstName.trim(),
      middleName: this.middleName.trim() || undefined,
      lastName: this.lastName.trim() || undefined,
      fatherName: this.fatherName.trim() || undefined,
      mobile: this.mobile.trim() || undefined,
      panNumber: this.panNumber.trim() || undefined,
      uanNumber: this.uanNumber.trim() || undefined,
      esicNumber: this.esicNumber.trim() || undefined,
      aadhaarNumber: this.aadhaarNumber.trim() || undefined,
      personalEmail: this.personalEmail.trim() || undefined,
      officialEmail: this.officialEmail.trim() || undefined,
      dateOfBirth: this.dateOfBirth || undefined,
      weeklyOff: this.weeklyOff.trim() || undefined,
      departmentId: this.departmentId || undefined,
      designationId: this.designationId || undefined,
      gradeId: this.gradeId || undefined,
      branchId: this.branchId || undefined,
      employeeTypeId: this.employeeTypeId || undefined,
      employeeCategoryId: this.employeeCategoryId || undefined,
      employmentStatusId: this.employmentStatusId || undefined,
      joiningTypeId: this.joiningTypeId || undefined,
      joiningDate: this.joiningDate,
    };

    this.saving.set(true);
    const request = this.mode === 'edit' && this.employee
      ? this.employeeService.update(this.employee.id, payload)
      : this.employeeService.create(payload);

    request.subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.success) {
          this.toast.success(this.mode === 'edit' ? 'Employee updated.' : `${res.data.displayName ?? res.data.firstName} created.`);
          this.saved.emit(res.data);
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

  protected cancel(): void {
    this.cancelled.emit();
  }
}
