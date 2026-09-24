import type { PermissionCode } from '@pon/shared';
import { RequestContext } from '../context/request-context';
import { ForbiddenError } from '@/lib/http';

/**
 * Phase 1: Super Admin bypasses tenant RBAC entirely (no tenant-level
 * permission catalog is enforced against platform users yet). Tenant users
 * are checked against the permissions embedded in their access token,
 * which are resolved from roles -> role_permissions at login/refresh time.
 */
export function requirePermission(code: PermissionCode): void {
  const store = RequestContext.current();
  if (store.actorType === 'SUPER_ADMIN') return;
  if (!store.permissions.includes(code)) {
    throw new ForbiddenError(code);
  }
}

/** Non-throwing check — for gating what a response *contains* (e.g. masking a field) rather than whether the route is reachable at all. */
export function hasPermission(code: PermissionCode): boolean {
  const store = RequestContext.current();
  return store.actorType === 'SUPER_ADMIN' || store.permissions.includes(code);
}

/**
 * Passes if the caller holds ANY one of the given codes — for a resource
 * reachable either through a broad, all-modules permission (e.g. Tenant
 * Admin's `NUMBER_CONFIG_MANAGE`) or a narrower, module-scoped one (e.g.
 * `NUMBER_CONFIG_CRM_MANAGE`). Throws the first code in the list if none match,
 * matching `requirePermission`'s error shape.
 */
export function requireAnyPermission(codes: PermissionCode[]): void {
  const store = RequestContext.current();
  if (store.actorType === 'SUPER_ADMIN') return;
  if (codes.some((code) => store.permissions.includes(code))) return;
  throw new ForbiddenError(codes[0]!);
}
