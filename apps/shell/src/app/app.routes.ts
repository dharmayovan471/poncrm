import type { Routes } from '@angular/router';

import { authGuard } from './core/auth/auth.guard';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { ShellComponent } from './layout/shell/shell.component';
import { PERMISSIONS } from '@pon/shared';
import { permissionGuard } from './core/auth/permission.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'crm/dashboard' },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      {
        path: 'dashboard',
        component: DashboardComponent,
        canActivate: [permissionGuard],
        data: { permission: PERMISSIONS.DASHBOARD_VIEW },
      },
      // No permission requirement: this is where the guard sends someone who
      // cannot reach the dashboard either.
      {
        path: 'md-dashboard',
        canActivate: [permissionGuard],
        data: { permission: PERMISSIONS.MD_DASHBOARD_VIEW },
        loadComponent: () => import('./features/md-dashboard/md-dashboard.component').then((m) => m.MdDashboardComponent),
      },
      {
        path: 'settings',
        loadChildren: () => import('./features/settings/settings.routes').then((m) => m.SETTINGS_ROUTES),
      },
      {
        path: 'no-access',
        loadComponent: () => import('./features/no-access/no-access.component').then((m) => m.NoAccessComponent),
      },
      {
        path: 'leads',
        loadChildren: () => import('./features/leads/leads.routes').then((m) => m.LEADS_ROUTES),
      },
      {
        path: 'crm',
        loadChildren: () => import('./features/crm/crm.routes').then((m) => m.CRM_ROUTES),
      },
      {
        path: 'ai',
        loadChildren: () => import('./features/ai/ai.routes').then((m) => m.AI_ROUTES),
      },
      {
        path: 'marketing',
        loadChildren: () => import('./features/marketing/marketing.routes').then((m) => m.MARKETING_ROUTES),
      },
      {
        path: 'purchase',
        loadChildren: () => import('./features/purchase/purchase.routes').then((m) => m.PURCHASE_ROUTES),
      },
      {
        path: 'sales',
        loadChildren: () => import('./features/sales/sales.routes').then((m) => m.SALES_ROUTES),
      },
      {
        path: 'inventory',
        loadChildren: () => import('./features/inventory/inventory.routes').then((m) => m.INVENTORY_ROUTES),
      },
      {
        path: 'warehouse',
        loadChildren: () => import('./features/warehouse/warehouse.routes').then((m) => m.WAREHOUSE_ROUTES),
      },
      {
        path: 'hrms',
        loadChildren: () => import('./features/hrms/hrms.routes').then((m) => m.HRMS_ROUTES),
      },
      {
        path: 'reports',
        loadChildren: () => import('./features/reports/reports.routes').then((m) => m.REPORTS_ROUTES),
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
  // Everything else bounces to /crm/dashboard, which will itself redirect to
  // the Next.js login page via authGuard if there's no valid session.
  { path: '**', redirectTo: 'crm/dashboard' },
];
