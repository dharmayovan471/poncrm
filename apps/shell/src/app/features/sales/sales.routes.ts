import type { Routes } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { withPermissions } from '../../core/auth/guard-routes';

/** Lazy-loaded children for `/sales`, mounted under the authenticated shell. */
const ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },

  {
    path: 'dashboard',
    loadComponent: () => import('./dashboard/sales-dashboard.component').then((m) => m.SalesDashboardComponent),
  },

  {
    path: 'quotations',
    loadComponent: () => import('./quotations/quotation-list.component').then((m) => m.QuotationListComponent),
  },
  {
    path: 'quotations/new',
    loadComponent: () => import('./quotations/quotation-form.component').then((m) => m.QuotationFormComponent),
  },
  {
    path: 'quotations/:id/edit',
    loadComponent: () => import('./quotations/quotation-form.component').then((m) => m.QuotationFormComponent),
  },
  {
    path: 'quotations/:id/revise',
    loadComponent: () => import('./quotations/revisions/quotation-revision-form.component').then((m) => m.QuotationRevisionFormComponent),
  },
  {
    path: 'quotations/:id',
    loadComponent: () => import('./quotations/quotation-detail.component').then((m) => m.QuotationDetailComponent),
  },

  {
    path: 'negotiations/dashboard',
    loadComponent: () => import('./negotiations/negotiation-dashboard.component').then((m) => m.NegotiationDashboardComponent),
  },
  {
    path: 'negotiations/new',
    loadComponent: () => import('./negotiations/negotiation-form.component').then((m) => m.NegotiationFormComponent),
  },
  {
    path: 'negotiations/:id',
    loadComponent: () => import('./negotiations/negotiation-detail.component').then((m) => m.NegotiationDetailComponent),
  },

  {
    path: 'orders',
    loadComponent: () => import('./orders/sale-order-list.component').then((m) => m.SaleOrderListComponent),
  },
  {
    path: 'orders/new',
    loadComponent: () => import('./orders/sale-order-form.component').then((m) => m.SaleOrderFormComponent),
  },
  {
    path: 'orders/:id/edit',
    loadComponent: () => import('./orders/sale-order-form.component').then((m) => m.SaleOrderFormComponent),
  },
  {
    path: 'orders/:id',
    loadComponent: () => import('./orders/sale-order-detail.component').then((m) => m.SaleOrderDetailComponent),
  },

  {
    path: 'delivery-plan',
    loadComponent: () => import('./deliveries/delivery-plan-board.component').then((m) => m.DeliveryPlanBoardComponent),
  },
  {
    path: 'deliveries',
    loadComponent: () => import('./deliveries/delivery-list.component').then((m) => m.DeliveryListComponent),
  },
  {
    path: 'deliveries/new',
    loadComponent: () => import('./deliveries/delivery-form.component').then((m) => m.DeliveryFormComponent),
  },
  {
    path: 'deliveries/:id',
    loadComponent: () => import('./deliveries/delivery-detail.component').then((m) => m.DeliveryDetailComponent),
  },

  {
    path: 'price-lists',
    loadComponent: () => import('./pricing/price-list-list.component').then((m) => m.PriceListListComponent),
  },
  {
    path: 'price-lists/new',
    loadComponent: () => import('./pricing/price-list-form.component').then((m) => m.PriceListFormComponent),
  },
  {
    path: 'price-lists/:id/edit',
    loadComponent: () => import('./pricing/price-list-form.component').then((m) => m.PriceListFormComponent),
  },
  {
    path: 'price-lists/:id',
    loadComponent: () => import('./pricing/price-list-detail.component').then((m) => m.PriceListDetailComponent),
  },
  {
    path: 'customer-prices',
    loadComponent: () => import('./pricing/customer-price-list.component').then((m) => m.CustomerPriceListComponent),
  },

  {
    path: 'invoices',
    loadComponent: () => import('./invoices/invoice-list.component').then((m) => m.InvoiceListComponent),
  },
  {
    path: 'invoices/new',
    loadComponent: () => import('./invoices/invoice-form.component').then((m) => m.InvoiceFormComponent),
  },
  {
    path: 'invoices/:id',
    loadComponent: () => import('./invoices/invoice-detail.component').then((m) => m.InvoiceDetailComponent),
  },
];

/** Each screen declares the permission its own API already demands. */
export const SALES_ROUTES: Routes = withPermissions(ROUTES, {
  dashboard: PERMISSIONS.SO_VIEW,
  quotations: PERMISSIONS.SQ_VIEW,
  'quotations/new': PERMISSIONS.SQ_CREATE,
  'quotations/:id/edit': PERMISSIONS.SQ_EDIT,
  'quotations/:id/revise': PERMISSIONS.QUOTATION_REVISION_CREATE,
  'negotiations/dashboard': PERMISSIONS.NEGOTIATION_VIEW,
  'negotiations/new': PERMISSIONS.NEGOTIATION_MANAGE,
  'negotiations/:id': PERMISSIONS.NEGOTIATION_VIEW,
  orders: PERMISSIONS.SO_VIEW,
  'orders/new': PERMISSIONS.SO_CREATE,
  'orders/:id/edit': PERMISSIONS.SO_EDIT,
  'delivery-plan': PERMISSIONS.SO_VIEW,
  deliveries: PERMISSIONS.DELIVERY_VIEW,
  'deliveries/new': PERMISSIONS.DELIVERY_CREATE,
  invoices: PERMISSIONS.SI_VIEW,
  'invoices/new': PERMISSIONS.SI_CREATE,
  'price-lists': PERMISSIONS.PRICE_LIST_VIEW,
  'price-lists/new': PERMISSIONS.PRICE_LIST_CREATE,
  'price-lists/:id/edit': PERMISSIONS.PRICE_LIST_EDIT,
  'price-lists/:id': PERMISSIONS.PRICE_LIST_VIEW,
  'customer-prices': PERMISSIONS.CUSTOMER_PRICE_VIEW,
});
