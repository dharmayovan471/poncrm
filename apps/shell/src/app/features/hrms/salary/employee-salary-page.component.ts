import { Component, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router } from '@angular/router';

import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { EmployeeSearchComponent } from '../../../shared/components/employee-search/employee-search.component';
import type { Employee } from '../models/employee.models';
import { EmployeeService } from '../services/employee.service';
import { SalaryTabComponent } from './salary-tab.component';

/**
 * Employee Salary Configuration — a dedicated, full-page screen at
 * `/hrms/payroll/employee-salary[/:id]`, not the small employee-detail popup
 * the spec explicitly rejects. Reuses `SalaryTabComponent` for the actual
 * structure/history/revision content (already a complete, well-tested
 * screen's worth of markup) rather than re-implementing it — only the
 * container (route, employee picker, page header) is new.
 */
@Component({
  selector: 'app-employee-salary-page',
  imports: [MatIconModule, BreadcrumbComponent, EmployeeSearchComponent, SalaryTabComponent],
  templateUrl: './employee-salary-page.component.html',
})
export class EmployeeSalaryPageComponent {
  private readonly employeeService = inject(EmployeeService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly employee = signal<Employee | null>(null);
  protected readonly loading = signal(false);

  constructor() {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) this.loadEmployee(id);
  }

  private loadEmployee(id: string): void {
    this.loading.set(true);
    this.employeeService.get(id).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.employee.set(res.data);
      },
      error: () => this.loading.set(false),
    });
  }

  protected onEmployeePicked(employee: Employee | null): void {
    if (!employee) return;
    void this.router.navigate(['/hrms/payroll/employee-salary', employee.id]);
  }

  protected changeEmployee(): void {
    void this.router.navigate(['/hrms/payroll/employee-salary']);
  }

  protected fullName(e: Employee): string {
    return e.displayName ?? [e.firstName, e.lastName].filter(Boolean).join(' ');
  }

  protected initials(name: string): string {
    const parts = name.trim().split(/\s+/);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase();
  }
}
