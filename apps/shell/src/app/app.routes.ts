import type { Routes } from '@angular/router';

import { authGuard } from './core/auth/auth.guard';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { ShellComponent } from './layout/shell/shell.component';
import { PERMISSIONS } from '@pon/shared';
import { permissionGuard } from './core/auth/permission.guard';
import { homeRedirectGuard, moduleGuard } from './core/auth/module.guard';

export const routes: Routes = [
  // Home depends on which modules the super admin enabled for the tenant.
  { path: '', pathMatch: 'full', canActivate: [authGuard, homeRedirectGuard], children: [] },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      // Common landing screen for every tenant: only their modules, their to-dos.
      {
        path: 'home',
        loadComponent: () => import('./features/home/home.component').then((m) => m.HomeComponent),
      },
      {
        path: 'dashboard',
        component: DashboardComponent,
        canActivate: [moduleGuard, permissionGuard],
        data: { permission: PERMISSIONS.DASHBOARD_VIEW, module: 'CRM' },
      },
      // No permission requirement: this is where the guard sends someone who
      // cannot reach the dashboard either.
      {
        path: 'md-dashboard',
        canActivate: [moduleGuard, permissionGuard],
        data: { permission: PERMISSIONS.MD_DASHBOARD_VIEW, module: 'CRM' },
        loadComponent: () => import('./features/md-dashboard/md-dashboard.component').then((m) => m.MdDashboardComponent),
      },
      {
        path: 'settings',
        canActivateChild: [moduleGuard],
        data: { module: 'SETTINGS' },
        loadChildren: () => import('./features/settings/settings.routes').then((m) => m.SETTINGS_ROUTES),
      },
      {
        path: 'no-access',
        loadComponent: () => import('./features/no-access/no-access.component').then((m) => m.NoAccessComponent),
      },
      {
        path: 'leads',
        canActivateChild: [moduleGuard],
        data: { module: 'CRM' },
        loadChildren: () => import('./features/leads/leads.routes').then((m) => m.LEADS_ROUTES),
      },
      {
        path: 'crm',
        canActivateChild: [moduleGuard],
        data: { module: 'CRM' },
        loadChildren: () => import('./features/crm/crm.routes').then((m) => m.CRM_ROUTES),
      },
      {
        path: 'ai',
        canActivateChild: [moduleGuard],
        data: { module: 'CRM' },
        loadChildren: () => import('./features/ai/ai.routes').then((m) => m.AI_ROUTES),
      },
      {
        path: 'marketing',
        canActivateChild: [moduleGuard],
        data: { module: 'MARKETING' },
        loadChildren: () => import('./features/marketing/marketing.routes').then((m) => m.MARKETING_ROUTES),
      },
      {
        path: 'purchase',
        canActivateChild: [moduleGuard],
        // Warehouse Master lives under /purchase but belongs to Inventory too.
        data: { module: ['PURCHASE', 'INVENTORY'] },
        loadChildren: () => import('./features/purchase/purchase.routes').then((m) => m.PURCHASE_ROUTES),
      },
      {
        path: 'sales',
        canActivateChild: [moduleGuard],
        data: { module: 'SALES' },
        loadChildren: () => import('./features/sales/sales.routes').then((m) => m.SALES_ROUTES),
      },
      {
        path: 'inventory',
        canActivateChild: [moduleGuard],
        data: { module: 'INVENTORY' },
        loadChildren: () => import('./features/inventory/inventory.routes').then((m) => m.INVENTORY_ROUTES),
      },
      {
        path: 'warehouse',
        canActivateChild: [moduleGuard],
        data: { module: 'WAREHOUSE' },
        loadChildren: () => import('./features/warehouse/warehouse.routes').then((m) => m.WAREHOUSE_ROUTES),
      },
      {
        path: 'hrms',
        canActivateChild: [moduleGuard],
        data: { module: ['HRMS', 'PAYROLL'] },
        loadChildren: () => import('./features/hrms/hrms.routes').then((m) => m.HRMS_ROUTES),
      },
      {
        path: 'reports',
        canActivateChild: [moduleGuard],
        data: { module: ['CRM', 'PURCHASE', 'INVENTORY', 'SALES', 'HRMS', 'PAYROLL'] },
        loadChildren: () => import('./features/reports/reports.routes').then((m) => m.REPORTS_ROUTES),
      },
      {
        path: 'accounts',
        canActivateChild: [moduleGuard],
        data: { module: 'ACCOUNTS' },
        loadChildren: () => import('./features/accounts/accounts.routes').then((m) => m.ACCOUNTS_ROUTES),
      },
      {
        path: 'notifications',
        canActivate: [permissionGuard],
        data: { permission: PERMISSIONS.NOTIFICATION_VIEW },
        loadComponent: () =>
          import('./features/notifications/notifications-page/notifications-page.component').then(
            (m) => m.NotificationsPageComponent,
          ),
      },
    ],
  },
  // Everything else goes to the tenant's home page; authGuard sends anyone
  // without a valid session to the Next.js login page first.
  { path: '**', canActivate: [authGuard, homeRedirectGuard], children: [] },
];
