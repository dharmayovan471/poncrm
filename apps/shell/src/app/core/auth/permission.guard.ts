import { inject } from '@angular/core';
import { Router, type ActivatedRouteSnapshot, type CanActivateFn } from '@angular/router';
import { PERMISSIONS, type PermissionCode } from '@pon/shared';
import { map, of, switchMap } from 'rxjs';

import { AuthService } from './auth.service';
import { ModuleService } from './module.service';
import { PermissionService } from './permission.service';
import { ToastService } from '../notifications/toast.service';

/**
 * Keeps a route out of reach when the user lacks the permission it declares:
 *
 *   { path: 'campaigns', canActivate: [permissionGuard],
 *     data: { permission: 'CAMPAIGN_VIEW' } }
 *
 * `permission` takes one code or several; `permissionMode: 'any'` allows a
 * screen reachable by more than one right.
 *
 * This is navigation hygiene, not access control — the screen's own API calls
 * would 403 anyway. It exists so a user lands on a clear message instead of an
 * empty page full of failed requests.
 */
export const permissionGuard: CanActivateFn = (route: ActivatedRouteSnapshot) => {
  const auth = inject(AuthService);
  const permissions = inject(PermissionService);
  const router = inject(Router);
  const toast = inject(ToastService);
  const modules = inject(ModuleService);

  const declared = route.data['permission'] as PermissionCode | PermissionCode[] | undefined;
  if (!declared) return true;
  const codes = Array.isArray(declared) ? declared : [declared];
  const mode = (route.data['permissionMode'] as 'all' | 'any' | undefined) ?? 'all';

  const decide = () => {
    const allowed = mode === 'any' ? permissions.hasAny(codes) : permissions.hasAll(codes);
    if (allowed) return true;

    toast.error('You do not have access to that screen.');

    // Home, not the login page: they are signed in, just not entitled here.
    // But the dashboard is itself guarded, so sending someone there who cannot
    // have it either would bounce them between two guards forever. `/no-access`
    // carries no requirement and is always reachable.
    // The lead dashboard is a CRM screen, so a tenant without CRM goes to
    // `/no-access` too rather than into the module guard's redirect.
    const home = permissions.has(PERMISSIONS.DASHBOARD_VIEW) && modules.has('CRM') ? '/dashboard' : '/no-access';
    void router.navigate([home]);
    return false;
  };

  // The permission set arrives with the session, so an unresolved session has
  // to be settled before the answer means anything.
  if (auth.status() === 'unknown') {
    return auth.me().pipe(switchMap(() => of(decide())));
  }
  return of(decide()).pipe(map((allowed) => allowed));
};
