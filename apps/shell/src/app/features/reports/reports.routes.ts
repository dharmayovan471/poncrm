import type { Routes } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { permissionGuard } from '../../core/auth/permission.guard';

/**
 * Two screens serve every report: the catalogue, and one viewer driven by the
 * report definition the server returns. Adding a report is a backend-only
 * change.
 */
export const REPORTS_ROUTES: Routes = [
  {
    path: '',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.REPORT_VIEW },
    loadComponent: () => import('./report-index/report-index.component').then((m) => m.ReportIndexComponent),
  },
  // The legacy lead reports screen keeps its own path.
  {
    path: 'leads',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.REPORT_VIEW },
    loadComponent: () => import('./lead-reports/lead-reports.component').then((m) => m.LeadReportsComponent),
  },
  {
    path: ':reportId',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.REPORT_VIEW },
    loadComponent: () => import('./report-viewer/report-viewer.component').then((m) => m.ReportViewerComponent),
  },
];
