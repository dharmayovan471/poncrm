import type { Routes } from '@angular/router';
import { PERMISSIONS } from '@pon/shared';

import { permissionGuard } from '../../core/auth/permission.guard';
import type { CrmMasterConfig } from '../crm/masters/crm-master.component';

/**
 * The marketing masters. They ride the same config-driven component as the CRM
 * masters — a campaign type differs from a lead source only in its label.
 */
const MASTERS: Array<{ path: string; config: CrmMasterConfig }> = [
  {
    path: 'campaign-types',
    config: {
      type: 'campaign-types',
      title: 'Campaign Types',
      subtitle: 'The kind of campaign — email, event, telecalling.',
    },
  },
  {
    path: 'channels',
    config: {
      type: 'marketing-channels',
      title: 'Marketing Channels',
      subtitle: 'The route a campaign reaches people by. Cost per channel drives the budget report.',
    },
  },
];

/**
 * Lazy-loaded children for `/marketing`, mounted under the authenticated shell.
 *
 * Each route declares the permission its own screen already needs to load
 * anything. The guard is navigation hygiene — the API enforces these
 * independently — so a user without the right lands on a clear message rather
 * than an empty page firing 403s.
 */
export const MARKETING_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },

  {
    path: 'campaigns',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.CAMPAIGN_VIEW },
    loadComponent: () => import('./campaigns/campaign-list.component').then((m) => m.CampaignListComponent),
  },
  // 'new' and ':id/edit' precede ':id' so the detail route does not swallow them.
  {
    path: 'campaigns/new',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.CAMPAIGN_CREATE },
    loadComponent: () => import('./campaigns/campaign-form.component').then((m) => m.CampaignFormComponent),
  },
  {
    path: 'campaigns/:id/edit',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.CAMPAIGN_EDIT },
    loadComponent: () => import('./campaigns/campaign-form.component').then((m) => m.CampaignFormComponent),
  },
  {
    path: 'campaigns/:id',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.CAMPAIGN_VIEW },
    loadComponent: () => import('./campaigns/campaign-detail.component').then((m) => m.CampaignDetailComponent),
  },

  {
    path: 'dashboard',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.CAMPAIGN_VIEW },
    loadComponent: () => import('./dashboard/marketing-dashboard.component').then((m) => m.MarketingDashboardComponent),
  },
  {
    path: 'segments',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.SEGMENT_VIEW },
    loadComponent: () => import('./segments/segment-list.component').then((m) => m.SegmentListComponent),
  },
  {
    path: 'segments/new',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.SEGMENT_MANAGE },
    loadComponent: () => import('./segments/segment-form.component').then((m) => m.SegmentFormComponent),
  },
  {
    path: 'segments/:id',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.SEGMENT_VIEW },
    loadComponent: () => import('./segments/segment-form.component').then((m) => m.SegmentFormComponent),
  },
  {
    path: 'opt-outs',
    canActivate: [permissionGuard],
    data: { permission: PERMISSIONS.CONSENT_VIEW },
    loadComponent: () => import('./consent/opt-out-register.component').then((m) => m.OptOutRegisterComponent),
  },

  ...MASTERS.map(({ path, config }) => ({
    path,
    canActivate: [permissionGuard],
    // The master screens are all served by one component behind one route, and
    // that route's API demands the CRM master right regardless of which master.
    data: { master: config, permission: PERMISSIONS.CRM_MASTER_VIEW },
    loadComponent: () => import('../crm/masters/crm-master.component').then((m) => m.CrmMasterComponent),
  })),
];
