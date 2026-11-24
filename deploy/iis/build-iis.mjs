/**
 * Assembles a deployable IIS bundle from builds that have already run.
 *
 * Produces dist-iis/ with two independently deployable halves:
 *
 *   dist-iis/web/   Angular static build + web.config  -> the IIS site root
 *   dist-iis/api/   Next.js standalone server          -> run as a Node service
 *
 * Run `npm run build:iis` from the repo root, which builds both apps first.
 *
 * Deliberately does NOT copy .env / .env.local: those hold live database and
 * S3 credentials, and a deployment bundle is exactly the kind of artefact that
 * gets copied to a share or a build server. The .env.example template is
 * shipped instead, to be filled in on the target machine.
 */
import { cp, mkdir, rm, writeFile, readFile, access } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.join(root, 'dist-iis');

const NEXT = path.join(root, 'apps/web/.next');
const STANDALONE = path.join(NEXT, 'standalone');
const ANGULAR = path.join(root, 'apps/shell/dist/shell/browser');

function fail(message) {
  console.error(`\n  ERROR  ${message}\n`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Preconditions — a partial bundle is worse than none, so check before copying.
// ---------------------------------------------------------------------------
if (!existsSync(STANDALONE)) {
  fail(
    'apps/web/.next/standalone is missing.\n' +
      '         Run `npm run build:web` first (next.config.ts must keep output: "standalone").',
  );
}
if (!existsSync(ANGULAR)) {
  fail('apps/shell/dist/shell/browser is missing.\n         Run `npm run build:shell` first.');
}

console.log('Assembling dist-iis/ ...\n');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

// ---------------------------------------------------------------------------
// API — the Next standalone tree
// ---------------------------------------------------------------------------
// The standalone output keeps the monorepo's shape (apps/web/server.js beside a
// hoisted node_modules), and server.js resolves its dependencies by walking up
// from its own directory. Copying the tree whole preserves that; flattening it
// would break module resolution at startup.
const apiOut = path.join(out, 'api');
// dereference: the standalone tree links workspace packages back into the repo's
// own node_modules. Windows refuses to recreate those symlinks without elevation,
// and a link pointing at a source tree the target server does not have would be
// useless anyway — so the bundle carries real files.
await cp(STANDALONE, apiOut, { recursive: true, dereference: true });

// Next deliberately leaves these two out of the standalone tree, because they
// are served as plain files rather than traced as code. Without them the app
// boots but every asset and chunk 404s.
await cp(path.join(NEXT, 'static'), path.join(apiOut, 'apps/web/.next/static'), { recursive: true });

const publicDir = path.join(root, 'apps/web/public');
if (existsSync(publicDir)) {
  await cp(publicDir, path.join(apiOut, 'apps/web/public'), { recursive: true });
}

// Next's standalone tracer copies any .env* it finds next to the app into the
// output. Those files hold live database, JWT and S3 credentials, and this
// bundle gets copied to servers and shares — so strip every one of them and
// ship a placeholder template instead. The verification pass at the end
// re-checks that none survived.
const stripped = [];
for (const name of readdirSync(path.join(apiOut, 'apps/web'))) {
  if (/^\.env($|\.)/.test(name)) {
    await rm(path.join(apiOut, 'apps/web', name), { force: true });
    stripped.push(name);
  }
}
if (stripped.length) console.log(`  strip ${stripped.join(', ')} (credentials — not shipped)`);

await cp(path.join(here, 'env.production.template'), path.join(apiOut, 'apps/web/.env.template'));

// A start script so the service wrapper has one unambiguous entry point, and
// nobody has to remember which directory server.js expects to run from.
await writeFile(
  path.join(apiOut, 'start-api.cmd'),
  [
    '@echo off',
    'REM Starts the SkyThings API. Run from this directory, or point your',
    'REM service wrapper (NSSM / node-windows) straight at this file.',
    'setlocal',
    'cd /d "%~dp0"',
    'set NODE_ENV=production',
    'if "%PORT%"=="" set PORT=3000',
    'if "%HOSTNAME%"=="" set HOSTNAME=127.0.0.1',
    'node apps\\web\\server.js',
    '',
  ].join('\r\n'),
  'utf8',
);

// ---------------------------------------------------------------------------
// Web — the Angular static build
// ---------------------------------------------------------------------------
const webOut = path.join(out, 'web');
await cp(ANGULAR, webOut, { recursive: true });
// Single-origin is the supported topology, so that variant ships as the live
// web.config. The split-host one rides along unused, for a deployment that
// genuinely puts the API on its own hostname.
await cp(path.join(here, 'web.config'), path.join(webOut, 'web.config'));
await cp(path.join(here, 'web.config.production'), path.join(out, 'web.config.split-host.example'));

// ---------------------------------------------------------------------------
// Database — migrations must travel with the build.
// ---------------------------------------------------------------------------
// The server has no repo checkout, so shipping the runner without the SQL it
// applies would leave the schema stranded a release behind the code — which
// surfaces as 500s on columns that do not exist yet.
const dbOut = path.join(out, 'db');
await mkdir(path.join(dbOut, 'migrations/meta'), { recursive: true });
// The .sql files and the journal, and nothing else: meta/*_snapshot.json is
// drizzle-kit's own generate-time state, 36 MB of it, which the runner never
// reads. Copying the folder wholesale made the bundle 80x larger than the
// migrations it carries.
const migrationsSrc = path.join(root, 'packages/db/migrations');
for (const name of readdirSync(migrationsSrc)) {
  if (name.endsWith('.sql')) await cp(path.join(migrationsSrc, name), path.join(dbOut, 'migrations', name));
}
await cp(path.join(migrationsSrc, 'meta/_journal.json'), path.join(dbOut, 'migrations/meta/_journal.json'));
await cp(path.join(here, 'apply-migrations.mjs'), path.join(dbOut, 'apply-migrations.mjs'));

// ---------------------------------------------------------------------------
// Ship the deployment notes beside the thing they describe.
// ---------------------------------------------------------------------------
await cp(path.join(here, 'README.md'), path.join(out, 'README.md'));

// ---------------------------------------------------------------------------
// Verify the bundle rather than trusting the copies.
// ---------------------------------------------------------------------------
const required = [
  ['api/apps/web/server.js', 'API entry point'],
  ['api/apps/web/.next/static', 'API static assets'],
  ['api/node_modules', 'API dependencies'],
  ['api/start-api.cmd', 'API start script'],
  ['web/index.html', 'Angular entry point'],
  ['web/web.config', 'IIS site configuration'],
  ['db/apply-migrations.mjs', 'Migration runner'],
  ['db/migrations/meta/_journal.json', 'Migration journal'],
];

let ok = true;
for (const [rel, label] of required) {
  const present = existsSync(path.join(out, rel));
  if (!present) ok = false;
  console.log(`  ${present ? 'ok  ' : 'MISS'}  ${rel.padEnd(32)} ${label}`);
}

// index.html must reference hashed bundles that actually exist, or the site
// serves a blank page — the one failure that looks like a working deployment.
const indexHtml = await readFile(path.join(webOut, 'index.html'), 'utf8');
const refs = [...indexHtml.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map((m) => m[1]);
for (const ref of refs) {
  const target = path.join(webOut, ref.replace(/^\//, ''));
  if (!existsSync(target)) {
    ok = false;
    console.log(`  MISS  index.html references ${ref}, which is not in the bundle`);
  }
}
console.log(`  ok    index.html -> ${refs.length} bundle reference(s), all present`);

// Every migration named in the journal must actually be in the bundle, or the
// runner stops partway through on a production database.
const shippedJournal = JSON.parse(await readFile(path.join(dbOut, 'migrations/meta/_journal.json'), 'utf8'));
const missingSql = shippedJournal.entries.filter((e) => !existsSync(path.join(dbOut, 'migrations', `${e.tag}.sql`)));
if (missingSql.length) {
  ok = false;
  for (const e of missingSql) console.log(`  MISS  db/migrations/${e.tag}.sql is named in the journal but not shipped`);
} else {
  console.log(`  ok    db/migrations -> ${shippedJournal.entries.length} migration(s), all present`);
}

// No .env may ride along. The standalone tracer can pull one in, and a stray
// copy from a previous test run is easy to leave behind; either way the bundle
// would carry live credentials to wherever it is copied next.
const strayEnv = [];
(function walk(dir, depth = 0) {
  if (depth > 4) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, depth + 1);
    else if (/^\.env($|\.)/.test(entry.name) && entry.name !== '.env.template') {
      strayEnv.push(path.relative(out, full));
    }
  }
})(out);
if (strayEnv.length) {
  ok = false;
  for (const f of strayEnv) console.log(`  LEAK  ${f} — an env file must not ship in the bundle`);
} else {
  console.log('  ok    no .env files in the bundle (template only)');
}

// Every Next-rendered page must be proxied by web.config, or it falls through
// to the Angular fallback. For /login that produces an endless reload loop, so
// this is checked here rather than discovered in production.
const nextPages = readdirSync(path.join(root, 'apps/web/src/app'), { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith('(') && e.name !== 'api')
  .map((e) => e.name);
const config = await readFile(path.join(webOut, 'web.config'), 'utf8');
const proxyRule = config.match(/<match url="\^\(([^)]+)\)/)?.[1].split('|') ?? [];
const unproxied = nextPages.filter((p) => !proxyRule.includes(p));
if (unproxied.length) {
  ok = false;
  console.log(`  MISS  web.config does not proxy Next route(s): ${unproxied.join(', ')}`);
} else {
  console.log(`  ok    web.config proxies every Next route (${nextPages.join(', ')})`);
}

if (!ok) fail('The bundle is incomplete — see MISS/LEAK lines above.');

console.log(`\nDone.  ${out}\n`);
console.log('  web/  -> copy to the IIS site folder (physical path)');
console.log('  api/  -> copy to the app server, fill in apps/web/.env, run start-api.cmd as a service');
console.log('\nRead dist-iis/README.md before the first deployment.\n');
