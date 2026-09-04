export const environment = {
  production: false,
  // Local dev: the Angular CLI dev-server proxy (see proxy.conf.json)
  // forwards any /api/* request from this app's origin (localhost:4200) to
  // the Next.js API on http://localhost:3000, so a relative base of ''
  // works here too - no need to hardcode a cross-origin URL.
  apiBaseUrl: '',
};
