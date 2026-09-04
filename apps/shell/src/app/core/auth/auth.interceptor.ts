import { HttpClient, HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';

import { environment } from '../../../environments/environment';
import { redirectToLogin } from './login-redirect';

/**
 * Combined auth interceptor for all API calls:
 *  - Attaches the httpOnly session cookie to every request to our API
 *    (`withCredentials: true`); the API itself is the only thing that can
 *    read/write that cookie, so nothing here touches token contents.
 *  - On a 401, tries a single `/api/auth/refresh` and retries the original
 *    request once. If the refresh also fails, hard-redirects to login.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApiRequest(req.url)) {
    return next(req);
  }

  const http = inject(HttpClient);
  const credentialedReq = req.clone({ withCredentials: true });

  if (isRefreshRequest(req.url)) {
    // Never try to "refresh" the refresh call itself - avoid infinite loops.
    return next(credentialedReq);
  }

  return next(credentialedReq).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        return throwError(() => error);
      }

      return http.post(`${environment.apiBaseUrl}/api/auth/refresh`, {}, { withCredentials: true }).pipe(
        switchMap(() => next(credentialedReq.clone())),
        catchError((refreshError: unknown) => {
          redirectToLogin();
          return throwError(() => refreshError);
        }),
      );
    }),
  );
};

function isApiRequest(url: string): boolean {
  return url.startsWith('/api') || url.startsWith(`${environment.apiBaseUrl}/api`);
}

function isRefreshRequest(url: string): boolean {
  return url.includes('/api/auth/refresh');
}
