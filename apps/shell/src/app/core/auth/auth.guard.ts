import { inject } from '@angular/core';
import type { CanActivateFn } from '@angular/router';
import { catchError, map, of } from 'rxjs';

import { AuthService } from './auth.service';
import { redirectToLogin } from './login-redirect';

/**
 * Protects tenant-facing routes. If the cached auth state already says
 * "authenticated" it allows navigation immediately; otherwise it confirms
 * the session with the API via `me()`. On any failure it hard-redirects the
 * browser to the Next.js login page rather than rendering a local route,
 * since Angular does not own any auth pages in this phase.
 */
export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);

  if (auth.status() === 'authenticated') {
    return true;
  }

  return auth.me().pipe(
    map((isAuthenticated) => {
      if (isAuthenticated) {
        return true;
      }
      redirectToLogin();
      return false;
    }),
    catchError(() => {
      redirectToLogin();
      return of(false);
    }),
  );
};
