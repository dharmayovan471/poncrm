import type { Routes } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { withPermissions } from '../../core/auth/guard-routes';

/** Lazy-loaded children for `/inventory`, mounted under the authenticated shell. */
const ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  {
    path: 'dashboard',
    loadComponent: () => import('./dashboard/stock-dashboard.component').then((m) => m.StockDashboardComponent),
  },
  {
    path: 'stock',
    loadComponent: () => import('./stock-overview/stock-overview.component').then((m) => m.StockOverviewComponent),
  },
  {
    path: 'ledger',
    loadComponent: () => import('./stock-ledger/stock-ledger.component').then((m) => m.StockLedgerComponent),
  },

  {
    path: 'adjustments',
    loadComponent: () => import('./adjustments/adjustment-list.component').then((m) => m.AdjustmentListComponent),
  },
  {
    path: 'adjustments/:id',
    loadComponent: () => import('./adjustments/adjustment-form.component').then((m) => m.AdjustmentFormComponent),
  },

  {
    path: 'transfers',
    loadComponent: () => import('./transfers/transfer-list.component').then((m) => m.TransferListComponent),
  },
  {
    path: 'transfers/new',
    loadComponent: () => import('./transfers/transfer-form.component').then((m) => m.TransferFormComponent),
  },
  {
    path: 'transfers/:id',
    loadComponent: () => import('./transfers/transfer-detail.component').then((m) => m.TransferDetailComponent),
  },

  {
    path: 'locations',
    loadComponent: () => import('./locations/locations.component').then((m) => m.LocationsComponent),
  },

  {
    path: 'stock-counts',
    loadComponent: () => import('./stock-counts/stock-count-list.component').then((m) => m.StockCountListComponent),
  },
  {
    path: 'stock-counts/new',
    loadComponent: () => import('./stock-counts/stock-count-new.component').then((m) => m.StockCountNewComponent),
  },
  {
    path: 'stock-counts/:id',
    loadComponent: () => import('./stock-counts/stock-count-detail.component').then((m) => m.StockCountDetailComponent),
  },

  {
    path: 'opening-stock',
    loadComponent: () => import('./opening-stock/opening-stock-list.component').then((m) => m.OpeningStockListComponent),
  },
  {
    path: 'opening-stock/:id',
    loadComponent: () => import('./opening-stock/opening-stock-form.component').then((m) => m.OpeningStockFormComponent),
  },
];

/** Each screen declares the permission its own API already demands. */
export const INVENTORY_ROUTES: Routes = withPermissions(ROUTES, {
  dashboard: PERMISSIONS.STOCK_VIEW,
  stock: PERMISSIONS.STOCK_VIEW,
  ledger: PERMISSIONS.STOCK_VIEW,
  adjustments: PERMISSIONS.STOCK_ADJUST,
  transfers: PERMISSIONS.STOCK_TRANSFER,
  locations: PERMISSIONS.LOCATION_VIEW,
  'stock-counts': PERMISSIONS.STOCK_COUNT_VIEW,
  'stock-counts/new': PERMISSIONS.STOCK_COUNT_MANAGE,
  'opening-stock': PERMISSIONS.OPENING_STOCK_MANAGE,
});
