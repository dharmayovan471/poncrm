export const environment = {
  production: true,
  // Production deployment assumption: the Angular shell is built as static
  // assets and served from the same origin as the Next.js app's API routes
  // (e.g. both behind one reverse proxy / same domain). That makes all API
  // calls same-origin, so a relative base of '' is correct here too.
  apiBaseUrl: '',
};
