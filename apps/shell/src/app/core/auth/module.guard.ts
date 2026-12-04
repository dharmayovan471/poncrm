import { inject } from '@angular/core';
import { Router, type ActivatedRouteSnapshot, type CanActivateFn } from '@angular/router';
import type { TenantModule } from '@pon/shared';
import { map, of } from 'rxjs';

import { AuthService } from './auth.service';
import { ModuleService } from './module.service';
import { ToastService } from '../notifications/toast.service';

/**
 * Keeps a route out of reach when the tenant does not have its module:
 *
 *   { path: 'hrms', canActivateChild: [moduleGuard], data: { module: 'HRMS' } }
 *
 * `module` takes one code or several (any of them is enough). Child routes
 * inherit the parent's `data`, so a child can widen it, as Customers does
 * for tenants that have Sales without CRM.
 */
export const moduleGuard: CanActivateFn = (route: ActivatedRouteSnapshot) => {
  const auth = inject(AuthService);
  const modules = inject(ModuleService);
  const router = inject(Router);
  const toast = inject(ToastService);

  const declared = route.data['module'] as TenantModule | TenantModule[] | undefined;
  if (!declared) return true;

  const decide = () => {
    if (modules.has(declared)) return true;
    // Arriving from login or an old bookmark is not the user's mistake: go home quietly.
    // Only a click inside the app on something the company does not have gets the message.
    if (router.navigated) toast.error('This module is not enabled for your company.');
    return router.parseUrl(modules.landingRoute());
  };

  if (auth.status() === 'unknown') return auth.me().pipe(map(() => decide()));
  return of(decide());
};

/** For `path: ''` and `**`: sends the user to their tenant's home page. */
export const homeRedirectGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const modules = inject(ModuleService);
  const router = inject(Router);
  const go = () => router.parseUrl(modules.landingRoute());
  if (auth.status() === 'unknown') return auth.me().pipe(map(() => go()));
  return go();
};
