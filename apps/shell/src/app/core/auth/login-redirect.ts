import { environment } from '../../../environments/environment';

/**
 * URL of the Next.js app's tenant login page.
 *
 * Production deployment assumption: the Angular shell and the Next.js app
 * (which owns all auth pages and API routes) are served from the same
 * origin behind one reverse proxy, so a relative '/login' is correct there.
 * In local dev the two apps run on different ports, so we need an absolute
 * URL to reach the Next.js dev server directly.
 */
const LOGIN_URL = environment.production ? '/login' : 'http://localhost:3000/login';

/** Hard-redirects the browser to the tenant login page. */
export function redirectToLogin(): void {
  window.location.href = LOGIN_URL;
}
