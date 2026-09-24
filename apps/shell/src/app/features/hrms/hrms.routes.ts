import type { Routes } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { permissionGuard } from '../../core/auth/permission.guard';

/** Lazy-loaded children for `/hrms`, mounted under the authenticated shell in `app.routes.ts`. Phase 1: Employees + Organization. Phase 2 adds Shifts + Attendance. Leave/Payroll follow. */
export const HRMS_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },

  {
    path: 'dashboard',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.HR_DASHBOARD_VIEW },
    loadComponent: () => import('./dashboard/hr-dashboard.component').then((m) => m.HrDashboardComponent),
  },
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
    path: 'me',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.HR_SELF_SERVICE },
    loadComponent: () => import('./self-service/self-service.component').then((m) => m.SelfServiceComponent),
  },
  {
    path: 'shifts',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.SHIFT_VIEW },
    loadComponent: () => import('./shifts/shift-list.component').then((m) => m.ShiftListComponent),
  },
  {
    path: 'attendance',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ATTENDANCE_VIEW },
    loadComponent: () => import('./attendance/attendance-sheet.component').then((m) => m.AttendanceSheetComponent),
  },
  {
    path: 'requests',
    canActivate: [permissionGuard],
    data: { permission: [PERMISSIONS.OD_VIEW, PERMISSIONS.PERMISSION_VIEW, PERMISSIONS.OVERTIME_VIEW], permissionMode: 'any' },
    loadComponent: () => import('./requests/request-list.component').then((m) => m.RequestListComponent),
  },
  {
    path: 'approvals',
    canActivate: [permissionGuard],
    data: {
      permission: [PERMISSIONS.LEAVE_APPROVE, PERMISSIONS.OD_APPROVE, PERMISSIONS.PERMISSION_APPROVE, PERMISSIONS.OVERTIME_APPROVE, PERMISSIONS.PAYROLL_APPROVE, PERMISSIONS.ATTENDANCE_APPROVE],
      permissionMode: 'any',
    },
    loadComponent: () => import('./approvals/approval-center.component').then((m) => m.ApprovalCenterComponent),
  },
  {
    path: 'leave',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.LEAVE_VIEW },
    loadComponent: () => import('./leave/leave-list.component').then((m) => m.LeaveListComponent),
  },
  {
    path: 'payroll/dashboard',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.PAYROLL_VIEW },
    loadComponent: () => import('./payroll/payroll-dashboard.component').then((m) => m.PayrollDashboardComponent),
  },
  {
    path: 'payroll',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.PAYROLL_VIEW },
    loadComponent: () => import('./payroll/payroll-run-list.component').then((m) => m.PayrollRunListComponent),
  },
  {
    path: 'payroll/setup',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.STATUTORY_VIEW },
    loadComponent: () => import('./payroll/payroll-setup.component').then((m) => m.PayrollSetupComponent),
  },
  {
    path: 'reports/statutory',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.HR_REPORT_VIEW },
    loadComponent: () => import('./payroll/statutory-reports.component').then((m) => m.StatutoryReportsComponent),
  },
  {
    path: 'payroll/employee-salary',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.SALARY_VIEW },
    loadComponent: () => import('./salary/employee-salary-page.component').then((m) => m.EmployeeSalaryPageComponent),
  },
  {
    path: 'payroll/employee-salary/:id',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.SALARY_VIEW },
    loadComponent: () => import('./salary/employee-salary-page.component').then((m) => m.EmployeeSalaryPageComponent),
  },
  {
    path: 'payroll/:id',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.PAYROLL_VIEW },
    loadComponent: () => import('./payroll/payroll-run-detail.component').then((m) => m.PayrollRunDetailComponent),
  },
  {
    path: 'loans',
    canActivate: [permissionGuard],
    data: { permission: [PERMISSIONS.LOAN_VIEW, PERMISSIONS.REIMBURSEMENT_VIEW], permissionMode: 'any' },
    loadComponent: () => import('./loans/loan-list.component').then((m) => m.LoanListComponent),
  },
  {
    path: 'exits',
    canActivate: [permissionGuard],
    data: { permission: [PERMISSIONS.EXIT_MANAGE, PERMISSIONS.FNF_PROCESS], permissionMode: 'any' },
    loadComponent: () => import('./exits/exit-list.component').then((m) => m.ExitListComponent),
  },
  {
    path: 'movements',
    canActivate: [permissionGuard],
    data: { permission: [PERMISSIONS.EMPLOYEE_VIEW, PERMISSIONS.EMPLOYEE_MOVEMENT_MANAGE], permissionMode: 'any' },
    loadComponent: () => import('./movements/movement-list.component').then((m) => m.MovementListComponent),
  },
  {
    path: 'organization/branches',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ORG_STRUCTURE_MANAGE },
    loadComponent: () => import('./organization/branch-list.component').then((m) => m.BranchListComponent),
  },
];
