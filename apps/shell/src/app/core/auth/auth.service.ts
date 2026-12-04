import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import type { Observable } from 'rxjs';
import { catchError, map, of, tap } from 'rxjs';
import type { ApiResponse, PermissionCode, UserPreferences } from '@pon/shared';

import { environment } from '../../../environments/environment';

export type AuthStatus = 'unknown' | 'authenticated' | 'unauthenticated';

/** Matches the JSON body of POST /api/auth/tenant/login. */
export interface TenantLoginResult {
  user: { id: string; email: string; firstName: string; lastName: string };
  tenant: { id: string; companyName: string };
}

/** Matches the JSON body of GET /api/auth/me for a TENANT_USER session. */
export interface TenantSessionUser {
  actorType: 'TENANT_USER';
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isTenantAdmin: boolean;
  tenant: {
    id: string;
    companyName: string;
    tenantCode: string;
    /** Modules the super admin enabled for this tenant. Absent on an older API: treated as "all". */
    enabledModules?: string[];
  } | null;
  preferences: UserPreferences;
  /** Exactly the codes the API enforces against. For rendering only. */
  permissions: PermissionCode[];
  /** True for a super admin, who bypasses tenant RBAC entirely server-side. */
  bypassesPermissions: boolean;
}

/**
 * Tenant-user authentication state and session calls.
 *
 * The API (Next.js, at /api/*) is responsible for issuing httpOnly auth
 * cookies on login/refresh - this service never reads or stores a token
 * itself. Every request that needs the session cookie relies on
 * `authInterceptor` to set `withCredentials: true`.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = environment.apiBaseUrl;

  private readonly _status = signal<AuthStatus>('unknown');
  private readonly _user = signal<TenantSessionUser | null>(null);

  /** Current auth status: 'unknown' until the first `me()` check resolves. */
  readonly status = this._status.asReadonly();
  /** Current session's profile, populated by `me()` (shape differs from the login response). */
  readonly user = this._user.asReadonly();
  readonly isAuthenticated = computed(() => this._status() === 'authenticated');

  /**
   * Logs a tenant user in. The API sets the session cookies on success.
   * Only flips the auth status here - call `me()` afterwards to populate
   * the full session profile, since the login response shape differs.
   */
  login(tenantCode: string, email: string, password: string): Observable<ApiResponse<TenantLoginResult>> {
    return this.http
      .post<ApiResponse<TenantLoginResult>>(`${this.apiBaseUrl}/api/auth/tenant/login`, {
        tenantCode,
        email,
        password,
      })
      .pipe(
        tap((res) => {
          if (res.success) {
            this._status.set('authenticated');
          }
        }),
      );
  }

  /** Logs the current user out and clears the local auth state. */
  logout(): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${this.apiBaseUrl}/api/auth/logout`, {}).pipe(
      tap(() => {
        this._status.set('unauthenticated');
        this._user.set(null);
      }),
    );
  }

  /**
   * Checks the current session against the API, updating local auth state.
   * Resolves `true` when authenticated, `false` otherwise (including on a
   * 401) - it never throws, so callers can use it directly in guards.
   */
  me(): Observable<boolean> {
    return this.http.get<ApiResponse<TenantSessionUser>>(`${this.apiBaseUrl}/api/auth/me`).pipe(
      map((res) => {
        if (res.success) {
          this._status.set('authenticated');
          this._user.set(res.data);
          return true;
        }
        this._status.set('unauthenticated');
        this._user.set(null);
        return false;
      }),
      catchError(() => {
        this._status.set('unauthenticated');
        this._user.set(null);
        return of(false);
      }),
    );
  }
}
