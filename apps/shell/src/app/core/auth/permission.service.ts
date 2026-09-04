import { Injectable, computed, inject } from '@angular/core';
import type { PermissionCode } from '@pon/shared';

import { AuthService } from './auth.service';

/**
 * What the current user may do, for rendering purposes only.
 *
 * This exists so the UI stops offering actions the API will refuse — a button
 * that always returns 403 is worse than no button. It is **not** a security
 * boundary: every one of these codes is enforced again server-side by
 * `requirePermission`, and hiding a control here changes nothing about what a
 * crafted request can reach.
 *
 * The set comes from `/auth/me`, which reads the same access-token claims the
 * server checks, so the two cannot drift apart.
 */
@Injectable({ providedIn: 'root' })
export class PermissionService {
  private readonly auth = inject(AuthService);

  /** A set, because these are looked up once per rendered control. */
  private readonly granted = computed(() => new Set(this.auth.user()?.permissions ?? []));

  /** A super admin is not checked against the tenant catalog at all. */
  private readonly bypasses = computed(() => this.auth.user()?.bypassesPermissions === true);

  /**
   * True when the session is still resolving.
   *
   * Callers render nothing rather than guessing: showing a control and then
   * snatching it away is worse than a brief absence, and defaulting to "allowed"
   * would flash actions at users who cannot use them.
   */
  readonly loading = computed(() => this.auth.status() === 'unknown');

  has(code: PermissionCode): boolean {
    if (this.bypasses()) return true;
    return this.granted().has(code);
  }

  /** True when the user holds every one of these. */
  hasAll(codes: PermissionCode[]): boolean {
    if (this.bypasses()) return true;
    return codes.every((code) => this.granted().has(code));
  }

  /** True when the user holds at least one — for a screen reachable several ways. */
  hasAny(codes: PermissionCode[]): boolean {
    if (this.bypasses()) return true;
    return codes.some((code) => this.granted().has(code));
  }
}
