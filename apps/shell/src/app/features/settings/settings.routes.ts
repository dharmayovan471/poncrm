import type { Routes } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { permissionGuard } from '../../core/auth/permission.guard';

/** Lazy-loaded children for `/settings`, mounted under the authenticated shell. */
export const SETTINGS_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./settings-home.component').then((m) => m.SettingsHomeComponent),
  },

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
    // Reachable by the all-modules superset OR any single module's VIEW —
    // a CRM-only user opens the screen and sees only their own module's
    // document types (the list API itself filters the same way).
    data: {
      permission: [
        PERMISSIONS.NUMBER_CONFIG_VIEW,
        PERMISSIONS.NUMBER_CONFIG_CRM_VIEW,
        PERMISSIONS.NUMBER_CONFIG_SALES_VIEW,
        PERMISSIONS.NUMBER_CONFIG_PURCHASE_VIEW,
        PERMISSIONS.NUMBER_CONFIG_INVENTORY_VIEW,
        PERMISSIONS.NUMBER_CONFIG_HRMS_VIEW,
        PERMISSIONS.NUMBER_CONFIG_MARKETING_VIEW,
      ],
      permissionMode: 'any',
    },
    loadComponent: () => import('./document-numbering/document-number-list.component').then((m) => m.DocumentNumberListComponent),
  },
  {
    path: 'document-numbering/:docType',
    canActivate: [permissionGuard],
    // Same "any module" reachability as the list — the actual per-docType
    // boundary is enforced by the API (GET/PUT .../[docType]), which knows
    // which module this specific docType belongs to and 403s accordingly.
    data: {
      permission: [
        PERMISSIONS.NUMBER_CONFIG_MANAGE,
        PERMISSIONS.NUMBER_CONFIG_CRM_MANAGE,
        PERMISSIONS.NUMBER_CONFIG_SALES_MANAGE,
        PERMISSIONS.NUMBER_CONFIG_PURCHASE_MANAGE,
        PERMISSIONS.NUMBER_CONFIG_INVENTORY_MANAGE,
        PERMISSIONS.NUMBER_CONFIG_HRMS_MANAGE,
        PERMISSIONS.NUMBER_CONFIG_MARKETING_MANAGE,
      ],
      permissionMode: 'any',
    },
    loadComponent: () => import('./document-numbering/document-number-form.component').then((m) => m.DocumentNumberFormComponent),
  },

  {
    path: 'terms-conditions',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.TERMS_SET_VIEW },
    loadComponent: () => import('./terms-sets/terms-sets.component').then((m) => m.TermsSetsComponent),
  },

  {
    path: 'document-templates',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.DOC_TEMPLATE_VIEW },
    loadComponent: () =>
      import('./document-templates/document-template-list.component').then((m) => m.DocumentTemplateListComponent),
  },
  {
    path: 'document-templates/:id',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.DOC_TEMPLATE_VIEW },
    loadComponent: () =>
      import('./document-templates/template-designer.component').then((m) => m.TemplateDesignerComponent),
  },
];
