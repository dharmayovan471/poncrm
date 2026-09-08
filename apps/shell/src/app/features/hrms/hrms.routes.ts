import type { Routes } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { permissionGuard } from '../../core/auth/permission.guard';

/** Lazy-loaded children for `/hrms`, mounted under the authenticated shell in `app.routes.ts`. Phase 1: Employees + Organization (Branches). Attendance/Leave/Payroll/etc. are added as later phases ship. */
export const HRMS_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'employees' },
  {
    path: 'employees',
    canActivate: [permissionGuard],
    data: { permission: [PERMISSIONS.EMPLOYEE_VIEW, PERMISSIONS.HR_SELF_SERVICE], permissionMode: 'any' },
    loadComponent: () => import('./employees/employee-list.component').then((m) => m.EmployeeListComponent),
  },
  {
    path: 'employees/new',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.EMPLOYEE_CREATE },
    loadComponent: () => import('./employees/employee-create-page.component').then((m) => m.EmployeeCreatePageComponent),
  },
  {
    path: 'employees/:id',
    canActivate: [permissionGuard],
    data: { permission: [PERMISSIONS.EMPLOYEE_VIEW, PERMISSIONS.HR_SELF_SERVICE], permissionMode: 'any' },
    loadComponent: () => import('./employees/employee-detail.component').then((m) => m.EmployeeDetailComponent),
  },
  {
    path: 'organization/branches',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ORG_STRUCTURE_MANAGE },
    loadComponent: () => import('./organization/branch-list.component').then((m) => m.BranchListComponent),
  },
];
