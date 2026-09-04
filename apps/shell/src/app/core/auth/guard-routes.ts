import type { Route, Routes } from '@angular/router';
import type { PermissionCode } from '@pon/shared';

import { permissionGuard } from './permission.guard';

/**
 * Stamps `permissionGuard` and the declared permission onto a route array.
 *
 * A feature with forty-odd routes would otherwise repeat the same two lines
 * forty-odd times, and the ones that got missed would be invisible — a route
 * with no guard looks exactly like a route that is meant to be open. Declaring
 * the map in one block makes the omissions readable.
 *
 * Longest matching prefix wins, so `orders/:id/amend` can demand a stronger
 * right than `orders`. A path with no entry is left ungated deliberately, which
 * is the honest default: the API still refuses it, and inventing a permission
 * here would be worse than admitting the route is open.
 */
export function withPermissions(routes: Routes, map: Record<string, PermissionCode>): Routes {
  const prefixes = Object.keys(map).sort((a, b) => b.length - a.length);

  return routes.map((route): Route => {
    const path = route.path ?? '';
    const match = prefixes.find((prefix) => path === prefix || path.startsWith(`${prefix}/`));
    if (!match) return route;

    return {
      ...route,
      canActivate: [...(route.canActivate ?? []), permissionGuard],
      data: { ...(route.data ?? {}), permission: map[match] },
    };
  });
}
