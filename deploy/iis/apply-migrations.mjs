/**
 * Applies every pending Drizzle migration against DATABASE_URL.
 *
 * Used instead of `drizzle-kit migrate`, which hangs on this database while
 * re-reading the older migrations. This reads the same journal and the same
 * `drizzle.__drizzle_migrations` ledger, so the two stay interchangeable: a
 * migration applied here is not re-applied by drizzle-kit, and vice versa.
 *
 * Usage, from the repo root on a machine that can reach the database:
 *
 *   set DATABASE_URL=postgresql://...
 *   node deploy/iis/apply-migrations.mjs           # apply everything pending
 *   node deploy/iis/apply-migrations.mjs --dry-run # list it without applying
 *
 * Each migration runs in its own transaction: a failure rolls that one back and
 * stops, leaving the ones before it applied and recorded.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));

/*
 * Runs from two places, so both are resolved rather than assumed:
 *   - the repo            -> packages/db/migrations, pg from packages/db
 *   - the deployed bundle -> ./migrations, pg from the API's node_modules
 * The server has no repo checkout, so the bundle carries its own copies.
 */
const inBundle = existsSync(path.join(here, 'migrations/meta/_journal.json'));
const root = path.resolve(here, '../..');
const migrationsDir = inBundle ? path.join(here, 'migrations') : path.join(root, 'packages/db/migrations');
const journalPath = path.join(migrationsDir, 'meta/_journal.json');

const pgHost = inBundle ? path.join(here, '../api/apps/web/package.json') : path.join(root, 'packages/db/package.json');
let Client;
try {
  ({ Client } = createRequire(pgHost)('pg'));
} catch {
  console.error(`\n  ERROR  Could not load the 'pg' driver from ${pgHost}.\n`);
  process.exit(1);
}

const dryRun = process.argv.includes('--dry-run');

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('\n  ERROR  DATABASE_URL is not set.\n');
  process.exit(1);
}

const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
const entries = [...journal.entries].sort((a, b) => a.idx - b.idx);

const client = new Client({ connectionString });
await client.connect();

try {
  // Drizzle creates these on its first run; a database that has never been
  // migrated by drizzle-kit would otherwise fail on the SELECT below.
  await client.query('create schema if not exists drizzle');
  await client.query(
    'create table if not exists drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)',
  );

  /*
   * Keyed on `created_at`, which both drizzle-kit and this script write from
   * the journal's `when`. Deliberately NOT on `hash`: drizzle-kit's hashing
   * does not reproduce a plain sha256 of the file, so matching on hash reports
   * already-applied migrations as pending — which on a production database
   * would mean re-running them.
   */
  const { rows } = await client.query('select created_at from drizzle.__drizzle_migrations');
  const applied = new Set(rows.map((r) => String(r.created_at)));

  const pending = [];
  for (const entry of entries) {
    const file = path.join(migrationsDir, `${entry.tag}.sql`);
    let sql;
    try {
      sql = readFileSync(file, 'utf8');
    } catch {
      console.error(`  ERROR  ${entry.tag}.sql is missing from the bundle`);
      process.exit(1);
    }
    const hash = createHash('sha256').update(sql).digest('hex');
    if (!applied.has(String(entry.when))) pending.push({ entry, sql, hash });
  }

  // A gap — something pending that sits *before* something already applied —
  // means the database was migrated out of order. Applying the gap now can
  // fail on objects a later migration already created, so say so plainly.
  const lastApplied = entries.filter((e) => applied.has(String(e.when))).at(-1);
  const outOfOrder = lastApplied ? pending.filter((p) => p.entry.idx < lastApplied.idx) : [];
  if (outOfOrder.length) {
    console.log('\n  WARNING  these are older than the newest applied migration:');
    for (const p of outOfOrder) console.log(`             ${p.entry.tag}`);
    console.log('           The database was migrated out of order. Review before applying.\n');
  }

  if (pending.length === 0) {
    console.log('\n  Database is up to date — nothing to apply.\n');
    process.exit(0);
  }

  console.log(`\n  ${pending.length} migration(s) pending:\n`);
  for (const p of pending) console.log(`    ${p.entry.tag}`);

  if (dryRun) {
    console.log('\n  --dry-run: nothing was applied.\n');
    process.exit(0);
  }

  console.log('');
  for (const { entry, sql, hash } of pending) {
    const statements = sql
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);

    await client.query('BEGIN');
    try {
      for (const statement of statements) await client.query(statement);
      await client.query(
        'insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2) on conflict do nothing',
        [hash, entry.when],
      );
      await client.query('COMMIT');
      console.log(`  applied  ${entry.tag}  (${statements.length} statement(s))`);
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`\n  FAILED   ${entry.tag} — rolled back.\n           ${err.message}\n`);
      console.error('  Migrations before this one remain applied. Fix the cause and re-run.\n');
      process.exit(1);
    }
  }

  console.log('\n  All migrations applied.\n');
} finally {
  await client.end();
}
