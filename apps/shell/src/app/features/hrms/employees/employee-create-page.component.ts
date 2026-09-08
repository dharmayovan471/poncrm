import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';

import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import type { Employee } from '../models/employee.models';
import { EmployeeFormComponent } from './employee-form.component';

@Component({
  selector: 'app-employee-create-page',
  imports: [BreadcrumbComponent, EmployeeFormComponent],
  template: `
    <div class="flex flex-col gap-4">
      <app-breadcrumb [items]="[{ label: 'Dashboard', route: '/dashboard' }, { label: 'HRMS' }, { label: 'Employees', route: '/hrms/employees' }, { label: 'New' }]" />
      <div>
        <h1 class="text-page-title">Create Employee</h1>
        <p class="text-sm text-gray-500 dark:text-gray-400">Create and onboard a new employee.</p>
      </div>
      <div class="theme-card bg-white p-4 dark:bg-gray-900">
        <app-employee-form mode="create" (saved)="onSaved($event)" (cancelled)="onCancel()" />
      </div>
    </div>
  `,
})
export class EmployeeCreatePageComponent {
  private readonly router = inject(Router);

  protected onSaved(employee: Employee): void {
    void this.router.navigate(['/hrms/employees', employee.id]);
  }

  protected onCancel(): void {
    void this.router.navigate(['/hrms/employees']);
  }
}
