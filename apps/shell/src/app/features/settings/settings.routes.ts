import type { Routes } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { permissionGuard } from '../../core/auth/permission.guard';

/** Lazy-loaded children for `/settings`, mounted under the authenticated shell. */
export const SETTINGS_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'roles' },

  {
    path: 'setup-master',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.SETUP_MASTER_VIEW },
    loadComponent: () => import('./setup-master/setup-master.component').then((m) => m.SetupMasterComponent),
  },

  {
    path: 'roles',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ROLE_VIEW },
    loadComponent: () => import('./roles/role-list.component').then((m) => m.RoleListComponent),
  },
  // 'new' precedes ':id' so the detail route does not swallow it.
  {
    path: 'roles/new',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ROLE_MANAGE },
    loadComponent: () => import('./roles/role-form.component').then((m) => m.RoleFormComponent),
  },
  {
    path: 'roles/:id',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.ROLE_VIEW },
    loadComponent: () => import('./roles/role-form.component').then((m) => m.RoleFormComponent),
  },

  {
    path: 'users',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.USER_VIEW },
    loadComponent: () => import('./users/user-list.component').then((m) => m.UserListComponent),
  },
  {
    path: 'users/new',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.USER_MANAGE },
    loadComponent: () => import('./users/user-form.component').then((m) => m.UserFormComponent),
  },
  {
    path: 'users/:id',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.USER_VIEW },
    loadComponent: () => import('./users/user-form.component').then((m) => m.UserFormComponent),
  },

  {
    path: 'financial-years',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.FINANCIAL_YEAR_VIEW },
    loadComponent: () => import('./financial-years/financial-year-list.component').then((m) => m.FinancialYearListComponent),
  },

  {
    path: 'document-numbering',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.NUMBER_CONFIG_VIEW },
    loadComponent: () => import('./document-numbering/document-number-list.component').then((m) => m.DocumentNumberListComponent),
  },
  {
    path: 'document-numbering/:docType',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.NUMBER_CONFIG_MANAGE },
    loadComponent: () => import('./document-numbering/document-number-form.component').then((m) => m.DocumentNumberFormComponent),
  },
];
