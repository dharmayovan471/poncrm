import type { Routes } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { withPermissions } from '../../core/auth/guard-routes';

/** Lazy-loaded children for `/warehouse`, mounted under the authenticated shell. */
const ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  {
    path: 'dashboard',
    loadComponent: () => import('./dashboard/warehouse-dashboard.component').then((m) => m.WarehouseDashboardComponent),
  },
  {
    path: 'putaway',
    loadComponent: () => import('./putaway/putaway-task-list.component').then((m) => m.PutawayTaskListComponent),
  },
  {
    path: 'picking',
    loadComponent: () => import('./picking/pick-task-list.component').then((m) => m.PickTaskListComponent),
  },
  {
    path: 'access-scope',
    loadComponent: () =>
      import('./access-scope/warehouse-access-scope.component').then((m) => m.WarehouseAccessScopeComponent),
  },
];

/** Each screen declares the permission its own API already demands. */
export const WAREHOUSE_ROUTES: Routes = withPermissions(ROUTES, {
  dashboard: PERMISSIONS.REPORT_VIEW,
  putaway: PERMISSIONS.PUTAWAY_VIEW,
  picking: PERMISSIONS.PICK_VIEW,
  'access-scope': PERMISSIONS.WAREHOUSE_ACCESS_MANAGE,
});
