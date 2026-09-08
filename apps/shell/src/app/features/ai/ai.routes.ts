import type { Routes } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { permissionGuard } from '../../core/auth/permission.guard';

export const AI_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  {
    path: 'dashboard',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.AI_VIEW },
    loadComponent: () => import('./ai-dashboard/ai-dashboard.component').then((m) => m.AiDashboardComponent),
  },
  {
    path: 'settings',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.AI_VIEW },
    loadComponent: () => import('./ai-settings/ai-settings.component').then((m) => m.AiSettingsComponent),
  },
];
