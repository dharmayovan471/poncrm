import type { Routes } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { permissionGuard } from '../../core/auth/permission.guard';

/** Lazy-loaded children for `/leads`, mounted under the authenticated shell in `app.routes.ts`. */
export const LEADS_ROUTES: Routes = [
  {
    path: '',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.LEAD_VIEW },
    loadComponent: () => import('./lead-list/lead-list.component').then((m) => m.LeadListComponent),
  },
  {
    path: 'new',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.LEAD_CREATE },
    loadComponent: () => import('./lead-form/lead-form-page.component').then((m) => m.LeadFormPageComponent),
  },
  {
    path: ':id',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.LEAD_VIEW },
    loadComponent: () => import('./lead-detail/lead-detail.component').then((m) => m.LeadDetailComponent),
  },
];
