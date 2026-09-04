export type ActorType = 'SUPER_ADMIN' | 'TENANT_USER';

/**
 * Deliberately small and fixed-size — identity claims only. Permissions and
 * warehouse access scope are resolved live per-request from the DB
 * (see resolveTenantUserPermissions/resolveWarehouseScope in
 * auth.service.ts) rather than embedded here: a tenant admin's full
 * permission set easily exceeds a browser's ~4096-byte per-cookie limit,
 * which silently drops the cookie rather than erroring — login appears to
 * succeed, then the very next request looks unauthenticated.
 */
export interface AccessTokenPayload {
  sub: string;
  actorType: ActorType;
  tenantId: string | null;
  /** Signed as `[]` — kept only so signAccessToken's shape matches verifyAccessToken's; never read for authorization. */
  permissions: string[];
}
