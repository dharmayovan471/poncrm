/**
 * Builds the SkyThings API (apps/web) into a self-contained Vercel publish
 * folder, the Vercel counterpart of deploy/iis/build-iis.mjs:
 *
 *   dist-vercel/api/
 *     .vercel/output/     Prebuilt Build Output (functions + static), standalone
 *     .vercel/project.json
 *     .env                The production values baked into this build
 *     publish.sh          Uploads the folder: vercel deploy --prebuilt --prod
 *
 * Run from the repo root:   npm run build:vercel-api
 * Then publish:             bash dist-vercel/api/publish.sh [project-name]
 *
 * Environment: values come from apps/web/.env.production (gitignored). Vercel
 * functions do not read .env files from the upload by contract, so every value
 * is written into each function's .vc-config.json `environment` map, which
 * Vercel loads at runtime. No variables need to be set in the dashboard.
 *
 * Unlike the IIS bundle, this folder DOES carry live credentials (by request:
 * the build is the deployment). dist-vercel/ is gitignored; do not copy it to
 * shares or attach it anywhere.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, lstatSync, rmSync, writeFileSync, mkdirSync, cpSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const ENV_FILE = path.join(root, 'apps/web/.env.production');
const LINK_DIR = path.join(root, '.vercel');
const BUILD_OUT = path.join(LINK_DIR, 'output');
const out = path.join(root, 'dist-vercel/api');

function fail(message) {
  console.error(`\n  ERROR  ${message}\n`);
  process.exit(1);
}

function run(cmd) {
  console.log(`\n$ ${cmd}`);
  execSync(cmd, { cwd: root, stdio: 'inherit' });
}

function parseEnv(file) {
  const env = {};
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const i = line.indexOf('=');
    let value = line.slice(i + 1).trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    env[line.slice(0, i).trim()] = value;
  }
  return env;
}

/** Every *.func directory in the output (symlinked aliases are skipped: they share a target). */
function funcDirs(dir, found = []) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = lstatSync(p);
    if (st.isSymbolicLink()) continue;
    if (!st.isDirectory()) continue;
    if (name.endsWith('.func')) found.push(p);
    else funcDirs(p, found);
  }
  return found;
}

// ---------------------------------------------------------------------------
// Preconditions
// ---------------------------------------------------------------------------
if (!existsSync(ENV_FILE)) {
  fail('apps/web/.env.production is missing.\n         Create it with the production API values (see .env for the keys).');
}
const env = parseEnv(ENV_FILE);
for (const key of ['DATABASE_URL', 'JWT_ACCESS_SECRET']) {
  if (!env[key]) fail(`${key} is empty in apps/web/.env.production.`);
}
// Names the Vercel/AWS Lambda runtime reserves: setting them fails the deploy
// with an opaque "internal error". Use S3_* for the app's own AWS credentials.
const RESERVED = /^(AWS_(REGION|DEFAULT_REGION|ACCESS_KEY_ID|SECRET_ACCESS_KEY|SESSION_TOKEN|EXECUTION_ENV|LAMBDA_.*)|LAMBDA_.*|_HANDLER|_X_AMZN_TRACE_ID|TZ|NOW_REGION)$/;
const reserved = Object.keys(env).filter((k) => RESERVED.test(k));
if (reserved.length) {
  fail(`Reserved on Vercel, rename in apps/web/.env.production: ${reserved.join(', ')}\n         (AWS_ACCESS_KEY_ID -> S3_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY -> S3_SECRET_ACCESS_KEY, AWS_REGION -> S3_REGION)`);
}
// Empty values mean "unset" (e.g. COOKIE_DOMAIN). NODE_ENV belongs to the runtime.
const runtimeEnv = Object.fromEntries(Object.entries(env).filter(([k, v]) => v !== '' && k !== 'NODE_ENV'));

if (!existsSync(path.join(root, 'node_modules/next'))) run('npm ci --no-audit --no-fund');

// ---------------------------------------------------------------------------
// Local project settings for `vercel build`. Keeps any real link IDs, but pins
// the build settings here so the result does not depend on the dashboard.
// ---------------------------------------------------------------------------
mkdirSync(LINK_DIR, { recursive: true });
const linkFile = path.join(LINK_DIR, 'project.json');
const link = existsSync(linkFile) ? JSON.parse(readFileSync(linkFile, 'utf8')) : {};
link.projectId ??= 'prj_local_build';
link.orgId ??= 'team_local_build';
link.settings = {
  ...(link.settings ?? {}),
  framework: 'nextjs',
  rootDirectory: 'apps/web',
  installCommand: 'echo "dependencies already installed by build-vercel-api"',
  buildCommand: null,
  outputDirectory: null,
  nodeVersion: '22.x',
};
writeFileSync(linkFile, JSON.stringify(link, null, 2));
// Present-but-empty stops `vercel build` from trying to pull dashboard env.
const pulled = path.join(LINK_DIR, '.env.production.local');
if (!existsSync(pulled)) writeFileSync(pulled, '');

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------
rmSync(BUILD_OUT, { recursive: true, force: true });
run('npx -y vercel@latest build --prod --yes --standalone');
if (!existsSync(path.join(BUILD_OUT, 'config.json'))) fail('vercel build produced no .vercel/output.');

// ---------------------------------------------------------------------------
// Assemble dist-vercel/api
// ---------------------------------------------------------------------------
console.log('\nAssembling dist-vercel/api/ ...');
rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, '.vercel'), { recursive: true });
cpSync(BUILD_OUT, path.join(out, '.vercel/output'), { recursive: true, verbatimSymlinks: true });

const funcs = funcDirs(path.join(out, '.vercel/output/functions'));
let stripped = 0;
for (const dir of funcs) {
  // Next's tracer copies every .env* beside the app into each function. The
  // dev .env holds a different DB user and COOKIE_DOMAIN=localhost, so keep
  // only the production file; the config map below is the source of truth.
  const appDir = path.join(dir, 'apps/web');
  for (const name of ['.env', '.env.local', '.env.example', '.env.development', '.env.development.local']) {
    const p = path.join(appDir, name);
    if (existsSync(p)) {
      rmSync(p);
      stripped++;
    }
  }

  const cfgFile = path.join(dir, '.vc-config.json');
  const cfg = JSON.parse(readFileSync(cfgFile, 'utf8'));
  cfg.environment = { ...(cfg.environment ?? {}), ...runtimeEnv };
  writeFileSync(cfgFile, JSON.stringify(cfg, null, 2));
}

// No IDs: publish.sh links the folder to the real project on first run.
writeFileSync(path.join(out, '.vercel/project.json'), JSON.stringify({ settings: link.settings }, null, 2));
cpSync(ENV_FILE, path.join(out, '.env'));
chmodSync(path.join(out, '.env'), 0o600);
cpSync(path.join(here, 'publish-api.sh'), path.join(out, 'publish.sh'));
chmodSync(path.join(out, 'publish.sh'), 0o755);

// ---------------------------------------------------------------------------
// Verify
// ---------------------------------------------------------------------------
const problems = [];
for (const dir of funcs) {
  const cfg = JSON.parse(readFileSync(path.join(dir, '.vc-config.json'), 'utf8'));
  for (const key of Object.keys(runtimeEnv)) {
    if (cfg.environment?.[key] !== runtimeEnv[key]) problems.push(`${path.relative(out, dir)} is missing ${key}`);
  }
  if (existsSync(path.join(dir, 'apps/web/.env'))) problems.push(`${path.relative(out, dir)} still has apps/web/.env`);
}
if (problems.length) fail(`Verification failed:\n         ${problems.join('\n         ')}`);

console.log(`
  Done: dist-vercel/api/
    functions:        ${funcs.length} (env baked in: ${Object.keys(runtimeEnv).length} keys)
    dev .env removed: ${stripped}
    APP_BASE_URL:     ${runtimeEnv.APP_BASE_URL ?? '(not set)'}

  Publish:  bash dist-vercel/api/publish.sh crm-api
`);
