/**
 * Builds the SkyThings web app (apps/shell, Angular) into a Vercel publish
 * folder, the Vercel counterpart of the dist-iis/web half:
 *
 *   dist-vercel/web/
 *     index.html, *.js, ...   Angular static build
 *     vercel.json             Routing - same rules as deploy/iis/web.config
 *     publish.sh              Uploads the folder to Vercel production
 *
 * Run from the repo root:   npm run build:vercel-web -- https://<api-host>
 * Then publish:             bash dist-vercel/web/publish.sh [project-name]
 *
 * One public origin, two apps (see deploy/iis/web.config.production for the
 * full reasoning): the Angular app calls /api with a relative base, auth rides
 * on HttpOnly cookies, and /login is a Next.js page. So every Next-owned path
 * is proxied to the API deployment, and everything else is the Angular app.
 */
import { execSync } from 'node:child_process';
import { existsSync, rmSync, mkdirSync, cpSync, writeFileSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const ANGULAR = path.join(root, 'apps/shell/dist/shell/browser');
const out = path.join(root, 'dist-vercel/web');

function fail(message) {
  console.error(`\n  ERROR  ${message}\n`);
  process.exit(1);
}

const apiArg = process.argv[2] ?? process.env.API_URL;
if (!apiArg) fail('Pass the API URL:  npm run build:vercel-web -- https://crm-api.vercel.app');
let apiOrigin;
try {
  const u = new URL(apiArg);
  if (u.protocol !== 'https:') throw new Error('not https');
  apiOrigin = u.origin;
} catch {
  fail(`"${apiArg}" is not a valid https URL.`);
}

if (!existsSync(path.join(root, 'node_modules/@angular/core'))) {
  execSync('npm ci --no-audit --no-fund', { cwd: root, stdio: 'inherit' });
}
console.log('\n$ npm run build -w apps/shell');
execSync('npm run build -w apps/shell', { cwd: root, stdio: 'inherit' });
if (!existsSync(path.join(ANGULAR, 'index.html'))) fail('apps/shell/dist/shell/browser/index.html is missing after the build.');

console.log('\nAssembling dist-vercel/web/ ...');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(ANGULAR, out, { recursive: true });

const NEXT_PATHS = 'api|_next|login|forgot-password|reset-password|admin';
const vercelJson = {
  $schema: 'https://openapi.vercel.sh/vercel.json',
  routes: [
    // 1. Everything Next.js owns -> the API deployment (mirrors NextAppProxy).
    //    $2 is empty for a bare /login, so no trailing slash is added (which
    //    Next would answer with a redirect to the API's own domain).
    { src: `^/(${NEXT_PATHS})(/.*)?$`, dest: `${apiOrigin}/$1$2` },
    // 2. Hashed bundles never change; index.html is served fresh by default.
    {
      src: '^/((chunk|main|polyfills|styles)-[0-9A-Za-z_-]{8,}\\.(js|css))$',
      headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
      continue: true,
    },
    // 3. Real files (bundles, assets, favicon) as-is ...
    { handle: 'filesystem' },
    // 4. ... and every other path is an Angular deep link (mirrors AngularRoutes).
    { src: '/.*', dest: '/index.html' },
  ],
};
writeFileSync(path.join(out, 'vercel.json'), JSON.stringify(vercelJson, null, 2) + '\n');

cpSync(path.join(here, 'publish-web.sh'), path.join(out, 'publish.sh'));
chmodSync(path.join(out, 'publish.sh'), 0o755);

console.log(`
  Done: dist-vercel/web/
    Next-owned paths proxied to: ${apiOrigin}

  Publish:  bash dist-vercel/web/publish.sh crm
`);
