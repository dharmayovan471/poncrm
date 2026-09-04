import type { Routes } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { withPermissions } from '../../core/auth/guard-routes';
import type { LookupConfig } from './lookups/lookup-master.component';

/** The six lookup masters, all served by one component parameterised via route `data`. */
const LOOKUPS: Array<{ path: string; config: LookupConfig }> = [
  {
    path: 'supplier-categories',
    config: {
      type: 'supplier-categories',
      title: 'Supplier Categories',
      subtitle: 'How suppliers are grouped commercially.',
      breadcrumbParent: 'Purchase',
    },
  },
  {
    path: 'supplier-types',
    config: {
      type: 'supplier-types',
      title: 'Supplier Types',
      subtitle: 'The nature of the relationship — manufacturer, distributor, importer.',
      breadcrumbParent: 'Purchase',
    },
  },
  {
    path: 'product-categories',
    config: {
      type: 'product-categories',
      title: 'Product Categories',
      subtitle: 'Category tree for products. A sub-category is a category with a parent.',
      breadcrumbParent: 'Purchase',
      hasParent: true,
    },
  },
  {
    path: 'brands',
    config: { type: 'brands', title: 'Brands', subtitle: 'Manufacturer or house brands.', breadcrumbParent: 'Purchase' },
  },
  {
    path: 'uoms',
    config: {
      type: 'uoms',
      title: 'Units of Measure',
      subtitle: 'The units products are stocked, bought and sold in.',
      breadcrumbParent: 'Purchase',
    },
  },
  {
    path: 'tax-groups',
    config: {
      type: 'tax-groups',
      title: 'Tax Groups',
      subtitle: 'Tax rates applied to purchase and sales lines.',
      breadcrumbParent: 'Purchase',
      hasRate: true,
    },
  },
];

/** Lazy-loaded children for `/purchase`, mounted under the authenticated shell. */
const ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },

  {
    path: 'dashboard',
    loadComponent: () => import('./dashboard/purchase-dashboard.component').then((m) => m.PurchaseDashboardComponent),
  },

  ...LOOKUPS.map(({ path, config }) => ({
    path,
    // Fresh component per master so switching between them re-reads the config.
    loadComponent: () => import('./lookups/lookup-master.component').then((m) => m.LookupMasterComponent),
    data: { lookup: config },
  })),

  // Currencies and payment terms carry fields the generic lookup does not
  // (base-currency flag, rate history, credit days), so they get their own screens.
  {
    path: 'currencies',
    loadComponent: () => import('./currencies/currencies.component').then((m) => m.CurrenciesComponent),
  },
  {
    path: 'payment-terms',
    loadComponent: () => import('./payment-terms/payment-terms.component').then((m) => m.PaymentTermsComponent),
  },

  {
    path: 'suppliers',
    loadComponent: () => import('./suppliers/supplier-list.component').then((m) => m.SupplierListComponent),
  },
  {
    path: 'suppliers/:id',
    loadComponent: () => import('./suppliers/supplier-form.component').then((m) => m.SupplierFormComponent),
  },

  {
    path: 'products',
    loadComponent: () => import('./products/product-list.component').then((m) => m.ProductListComponent),
  },
  {
    path: 'products/:id',
    loadComponent: () => import('./products/product-form.component').then((m) => m.ProductFormComponent),
  },

  {
    path: 'warehouses',
    loadComponent: () => import('./warehouses/warehouse-list.component').then((m) => m.WarehouseListComponent),
  },
  {
    path: 'warehouses/:id',
    loadComponent: () => import('./warehouses/warehouse-form.component').then((m) => m.WarehouseFormComponent),
  },

  {
    path: 'requisitions',
    loadComponent: () => import('./requisitions/requisition-list.component').then((m) => m.RequisitionListComponent),
  },
  {
    path: 'requisitions/:id',
    loadComponent: () => import('./requisitions/requisition-form.component').then((m) => m.RequisitionFormComponent),
  },

  {
    path: 'rfqs',
    loadComponent: () => import('./rfqs/rfq-list.component').then((m) => m.RfqListComponent),
  },
  {
    path: 'rfqs/new',
    loadComponent: () => import('./rfqs/rfq-form.component').then((m) => m.RfqFormComponent),
  },
  // Declared before `:id` so the detail route doesn't swallow the comparison path.
  {
    path: 'rfqs/:id/comparison',
    loadComponent: () =>
      import('./comparison/quotation-comparison.component').then((m) => m.QuotationComparisonComponent),
  },
  {
    path: 'rfqs/:id',
    loadComponent: () => import('./rfqs/rfq-detail.component').then((m) => m.RfqDetailComponent),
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
    path: 'quotations/:id',
    loadComponent: () => import('./quotations/quotation-detail.component').then((m) => m.QuotationDetailComponent),
  },

  {
    path: 'orders',
    loadComponent: () => import('./orders/purchase-order-list.component').then((m) => m.PurchaseOrderListComponent),
  },
  {
    path: 'orders/new',
    loadComponent: () => import('./orders/purchase-order-form.component').then((m) => m.PurchaseOrderFormComponent),
  },
  // `:id/edit` and `:id/amend` are declared before `:id` so the detail route
  // doesn't swallow them.
  {
    path: 'orders/:id/edit',
    loadComponent: () => import('./orders/purchase-order-form.component').then((m) => m.PurchaseOrderFormComponent),
  },
  {
    path: 'orders/:id/amend',
    loadComponent: () => import('./orders/purchase-order-form.component').then((m) => m.PurchaseOrderFormComponent),
  },
  {
    path: 'orders/:id',
    loadComponent: () => import('./orders/purchase-order-detail.component').then((m) => m.PurchaseOrderDetailComponent),
  },

  {
    path: 'grns',
    loadComponent: () => import('./grn/grn-list.component').then((m) => m.GrnListComponent),
  },
  {
    path: 'grns/new',
    loadComponent: () => import('./grn/grn-form.component').then((m) => m.GrnFormComponent),
  },
  {
    path: 'grns/:id',
    loadComponent: () => import('./grn/grn-detail.component').then((m) => m.GrnDetailComponent),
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

  {
    path: 'returns',
    loadComponent: () => import('./returns/purchase-return-list.component').then((m) => m.PurchaseReturnListComponent),
  },
  {
    path: 'returns/new',
    loadComponent: () => import('./returns/purchase-return-form.component').then((m) => m.PurchaseReturnFormComponent),
  },
  {
    path: 'returns/:id',
    loadComponent: () => import('./returns/purchase-return-detail.component').then((m) => m.PurchaseReturnDetailComponent),
  },
];

/** Each screen declares the permission its own API already demands. */
export const PURCHASE_ROUTES: Routes = withPermissions(ROUTES, {
  dashboard: PERMISSIONS.REPORT_VIEW,
  suppliers: PERMISSIONS.SUPPLIER_VIEW,
  'supplier-categories': PERMISSIONS.SUPPLIER_VIEW,
  'supplier-types': PERMISSIONS.SUPPLIER_VIEW,
  products: PERMISSIONS.PRODUCT_VIEW,
  'product-categories': PERMISSIONS.PRODUCT_VIEW,
  brands: PERMISSIONS.PRODUCT_VIEW,
  uoms: PERMISSIONS.PRODUCT_VIEW,
  'tax-groups': PERMISSIONS.PRODUCT_VIEW,
  warehouses: PERMISSIONS.WAREHOUSE_VIEW,
  currencies: PERMISSIONS.CURRENCY_VIEW,
  'payment-terms': PERMISSIONS.PAYMENT_TERM_VIEW,
  requisitions: PERMISSIONS.PR_VIEW,
  rfqs: PERMISSIONS.RFQ_VIEW,
  'rfqs/new': PERMISSIONS.RFQ_CREATE,
  quotations: PERMISSIONS.QUOTATION_VIEW,
  'quotations/new': PERMISSIONS.QUOTATION_CREATE,
  orders: PERMISSIONS.PO_VIEW,
  // Amending a live order is a stronger right than opening one.
  'orders/:id/amend': PERMISSIONS.PO_AMEND,
  'orders/new': PERMISSIONS.PO_CREATE,
  'orders/:id/edit': PERMISSIONS.PO_EDIT,
  grns: PERMISSIONS.GRN_VIEW,
  'grns/new': PERMISSIONS.GRN_CREATE,
  invoices: PERMISSIONS.INVOICE_VIEW,
  'invoices/new': PERMISSIONS.INVOICE_CREATE,
  returns: PERMISSIONS.PURCHASE_RETURN_VIEW,
  'returns/new': PERMISSIONS.PURCHASE_RETURN_CREATE,
});
