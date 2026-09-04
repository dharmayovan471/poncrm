import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse } from '@pon/shared';

/** Query param values `ApiService` accepts - `null`/`undefined`/`''` are dropped rather than sent. */
export type ApiQueryParams = Record<string, string | number | boolean | null | undefined>;

/**
 * Single place every feature service routes its HTTP calls through.
 *
 * Always hits a same-origin, relative `/api/...` path - the dev proxy
 * (`proxy.conf.json`) and `authInterceptor` (credentials + 401 refresh retry)
 * take care of the rest, so feature services never need to inject
 * `HttpClient` directly or know about `environment.apiBaseUrl`.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  get<T>(path: string, params?: ApiQueryParams): Observable<ApiResponse<T>> {
    return this.http.get<ApiResponse<T>>(this.url(path), { params: this.buildParams(params) });
  }

  post<T>(path: string, body?: unknown): Observable<ApiResponse<T>> {
    return this.http.post<ApiResponse<T>>(this.url(path), body ?? {});
  }

  /** Replaces a collection wholesale, e.g. a sales team's membership. */
  put<T>(path: string, body?: unknown): Observable<ApiResponse<T>> {
    return this.http.put<ApiResponse<T>>(this.url(path), body ?? {});
  }

  patch<T>(path: string, body?: unknown): Observable<ApiResponse<T>> {
    return this.http.patch<ApiResponse<T>>(this.url(path), body ?? {});
  }

  delete<T>(path: string, params?: ApiQueryParams): Observable<ApiResponse<T>> {
    return this.http.delete<ApiResponse<T>>(this.url(path), { params: this.buildParams(params) });
  }

  /** A raw file download (not JSON) — e.g. a proxied attachment. Angular sets the multipart boundary itself when `body` is a `FormData`, so `post()` doubles as the upload path with no change needed. */
  getBlob(path: string): Observable<Blob> {
    return this.http.get(this.url(path), { responseType: 'blob' });
  }

  /**
   * Builds a `?a=1&b=2` query string for links that can't go through
   * `HttpClient` at all - e.g. the CSV export anchor, which must be a real
   * same-origin, cookie-authenticated navigation rather than a fetch+blob.
   */
  toQueryString(params?: ApiQueryParams): string {
    const httpParams = this.buildParams(params);
    const qs = httpParams.toString();
    return qs ? `?${qs}` : '';
  }

  /** Resolves a feature-relative path (e.g. `tenant/leads`) to `/api/tenant/leads`. */
  toApiPath(path: string): string {
    return this.url(path);
  }

  private url(path: string): string {
    const normalized = path.startsWith('/') ? path : `/${path}`;
    return normalized.startsWith('/api') ? normalized : `/api${normalized}`;
  }

  private buildParams(params?: ApiQueryParams): HttpParams {
    let httpParams = new HttpParams();
    if (!params) return httpParams;
    for (const [key, value] of Object.entries(params)) {
      if (value === null || value === undefined || value === '') continue;
      httpParams = httpParams.set(key, String(value));
    }
    return httpParams;
  }
}
