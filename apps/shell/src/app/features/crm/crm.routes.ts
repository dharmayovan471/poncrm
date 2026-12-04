import { PERMISSIONS } from '@pon/shared';
import { permissionGuard } from '../../core/auth/permission.guard';
import type { Routes } from '@angular/router';
import type { CrmMasterConfig } from './masters/crm-master.component';

/**
 * The ten CRM masters, all served by one component parameterised via route
 * `data`. They differ only in labels and which optional fields apply.
 */
const MASTERS: Array<{ path: string; config: CrmMasterConfig }> = [
  {
    path: 'lead-sources',
    config: {
      type: 'lead-sources',
      title: 'Lead Sources',
      subtitle: 'Where leads come from. Drives source-performance reporting.',
    },
  },
  {
    path: 'lead-statuses',
    config: {
      type: 'lead-statuses',
      title: 'Lead Statuses',
      subtitle: 'Rename these freely — the behaviour beside each one is what the system reads.',
      hasBehaviour: true,
      hasColour: true,
      orderable: true,
    },
  },
  {
    path: 'lead-stages',
    config: {
      type: 'lead-stages',
      title: 'Lead Stages',
      subtitle: 'The pipeline. Probability drives weighted pipeline value.',
      hasBehaviour: true,
      hasProbability: true,
      hasColour: true,
      orderable: true,
    },
  },
  {
    path: 'lead-temperatures',
    config: {
      type: 'lead-temperatures',
      title: 'Lead Temperatures',
      subtitle: 'How warm a lead is. Shown as a badge across the CRM.',
      hasColour: true,
      orderable: true,
    },
  },
  {
    path: 'customer-types',
    config: { type: 'customer-types', title: 'Customer Types', subtitle: 'How customers are classified commercially.' },
  },
  {
    path: 'industries',
    config: { type: 'industries', title: 'Industries', subtitle: 'The sector a lead or customer operates in.' },
  },
  {
    path: 'activity-types',
    config: { type: 'activity-types', title: 'Activity Types', subtitle: 'The kinds of contact logged against a lead.' },
  },
  {
    path: 'lost-reasons',
    config: { type: 'lost-reasons', title: 'Lost Reasons', subtitle: 'Why deals are lost. Drives the lost-opportunity analysis.' },
  },
  {
    path: 'product-types',
    config: {
      type: 'product-types',
      title: 'Product Types',
      subtitle: 'Software, Hardware, AMC, Training… decides which requirement questions load before a specific product is known.',
      orderable: true,
    },
  },
  {
    path: 'territories',
    config: { type: 'territories', title: 'Territories', subtitle: 'Geographic ownership for leads and customers.', hasRegion: true },
  },
  {
    path: 'sales-teams',
    config: { type: 'sales-teams', title: 'Sales Teams', subtitle: 'Groups of salespeople, optionally tied to a territory.', hasTerritory: true },
  },
];

/**
 * Lazy-loaded children for `/crm`, mounted under the authenticated shell.
 *
 * Each route declares the permission its screen already needs. The guard is
 * navigation hygiene, not access control — the API enforces the same codes
 * independently.
 */
export const CRM_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },

  {
    path: 'dashboard',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.LEAD_VIEW },
    loadComponent: () => import('./dashboard/crm-dashboard.component').then((m) => m.CrmDashboardComponent),
  },

  {
    path: 'pipeline',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.OPPORTUNITY_VIEW },
    loadComponent: () => import('./pipeline/pipeline-board.component').then((m) => m.PipelineBoardComponent),
  },

  {
    path: 'opportunities',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.OPPORTUNITY_VIEW },
    loadComponent: () => import('./opportunities/opportunity-list.component').then((m) => m.OpportunityListComponent),
  },
  // 'new' and ':id/edit' precede ':id' so the detail route does not swallow them.
  {
    // The multi-step create page, mirroring the Lead wizard's own capture.
    // Edit keeps the simpler single-page form below, exactly as Lead does.
    path: 'opportunities/new',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.OPPORTUNITY_CREATE },
    loadComponent: () => import('./opportunities/opportunity-form-page.component').then((m) => m.OpportunityFormPageComponent),
  },
  {
    path: 'opportunities/:id/edit',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.OPPORTUNITY_EDIT },
    loadComponent: () => import('./opportunities/opportunity-form.component').then((m) => m.OpportunityFormComponent),
  },
  {
    path: 'opportunities/:id',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.OPPORTUNITY_VIEW },
    loadComponent: () => import('./opportunities/opportunity-detail.component').then((m) => m.OpportunityDetailComponent),
  },

  {
    path: 'tasks',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.TASK_VIEW },
    loadComponent: () => import('./tasks/task-list.component').then((m) => m.TaskListComponent),
  },

  {
    path: 'duplicates',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.LEAD_VIEW },
    loadComponent: () => import('./duplicates/duplicates.component').then((m) => m.DuplicatesComponent),
  },
  {
    path: 'customers',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.CUSTOMER_VIEW, module: ['CRM', 'SALES'] },
    loadComponent: () => import('./customers/customer-list.component').then((m) => m.CustomerListComponent),
  },
  // 'new' and ':id/edit' come before ':id' so the detail route does not swallow them.
  {
    path: 'customers/new',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.CUSTOMER_CREATE, module: ['CRM', 'SALES'] },
    loadComponent: () => import('./customers/customer-form.component').then((m) => m.CustomerFormComponent),
  },
  {
    path: 'customers/:id/edit',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.CUSTOMER_EDIT, module: ['CRM', 'SALES'] },
    loadComponent: () => import('./customers/customer-form.component').then((m) => m.CustomerFormComponent),
  },
  {
    path: 'customers/:id',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.CUSTOMER_VIEW, module: ['CRM', 'SALES'] },
    loadComponent: () => import('./customers/customer-detail.component').then((m) => m.CustomerDetailComponent),
  },

  {
    path: 'products',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.PRODUCT_VIEW, basePath: '/crm/products', breadcrumbParent: 'CRM' },
    loadComponent: () => import('../purchase/products/product-list.component').then((m) => m.ProductListComponent),
  },
  // 'new' precedes ':id' so the detail route does not swallow it.
  {
    path: 'products/new',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.PRODUCT_VIEW, basePath: '/crm/products', breadcrumbParent: 'CRM' },
    loadComponent: () => import('../purchase/products/product-form.component').then((m) => m.ProductFormComponent),
  },
  {
    path: 'products/:id',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.PRODUCT_VIEW, basePath: '/crm/products', breadcrumbParent: 'CRM' },
    loadComponent: () => import('../purchase/products/product-form.component').then((m) => m.ProductFormComponent),
  },

  {
    path: 'question-templates',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.PRODUCT_QUESTION_TEMPLATE_VIEW },
    loadComponent: () => import('./question-templates/question-template-list.component').then((m) => m.QuestionTemplateListComponent),
  },
  // 'new' precedes ':id' so the detail route does not swallow it.
  {
    path: 'question-templates/new',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.PRODUCT_QUESTION_TEMPLATE_MANAGE },
    loadComponent: () => import('./question-templates/question-template-form.component').then((m) => m.QuestionTemplateFormComponent),
  },
  {
    path: 'question-templates/:id',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.PRODUCT_QUESTION_TEMPLATE_VIEW },
    loadComponent: () => import('./question-templates/question-template-form.component').then((m) => m.QuestionTemplateFormComponent),
  },

  ...MASTERS.map(({ path, config }) => ({
    path,
    canActivate: [permissionGuard],
    // Fresh component per master so switching between them re-reads the config.
    loadComponent: () => import('./masters/crm-master.component').then((m) => m.CrmMasterComponent),
    data: { master: config, permission: PERMISSIONS.CRM_MASTER_VIEW },
  })),
];
