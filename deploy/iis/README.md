# Deploying SkyThings to IIS

Two halves, one origin:

| Folder | What it is | How it runs |
|---|---|---|
| `web/` | Angular static build | Served directly by IIS as the site root |
| `api/` | Next.js standalone server | A Node process on `127.0.0.1:3000`, reverse-proxied by IIS at `/api` |

**They must share one public origin.** The Angular app calls the API with a relative
base (`apiBaseUrl: ''`) and authentication rides on `HttpOnly` cookies. Hosting the
API on a second hostname or port breaks login — this is not a preference, it is how
the app is built.

---

## Read this first — two things that will otherwise cost you an afternoon

**1. HTTPS is mandatory.** The session cookies are issued with the `Secure` flag
whenever `NODE_ENV=production` ([session-cookies.ts](../../apps/web/src/lib/session-cookies.ts)).
Over plain HTTP the browser silently discards them, so login appears to succeed and
then every subsequent request is unauthenticated. Bind a certificate before testing.

**2. ARR's proxy must be enabled at server level.** Installing the module is not
enough. In IIS Manager, select the **server node** (not the site) →
*Application Request Routing Cache* → *Server Proxy Settings* → tick
**Enable proxy** → Apply. Without it every `/api` call returns `404.4` or `500.52`,
which reads like a broken rewrite rule rather than a missing setting.

---

## Prerequisites on the server

- **Node.js 20 LTS or newer** (the build targets Node 24 locally; 20+ is the floor).
- **IIS** with:
  - [URL Rewrite 2.1](https://www.iis.net/downloads/microsoft/url-rewrite)
  - [Application Request Routing 3.0](https://www.iis.net/downloads/microsoft/application-request-routing)
- Network access from the server to your PostgreSQL instance and to S3.

---

## Build

From the repo root, on a machine with the toolchain:

```bash
npm ci
npm run build:iis
```

That runs both production builds and assembles `dist-iis/`. The script fails loudly
if either build is missing, and verifies that every bundle `index.html` references
is actually present — a blank white page is otherwise indistinguishable from a
working deployment.

Copy `dist-iis/web` and `dist-iis/api` to the server.

---

## Deploy the API

1. Put `api/` somewhere outside the web root, e.g. `C:\apps\skythings-api`.
   It must **not** sit inside the IIS site folder, or the source becomes downloadable.

2. Create `apps\web\.env` from the shipped `apps\web\.env.template` and fill it in.
   The values that matter for a production host:

   | Variable | Notes |
   |---|---|
   | `DATABASE_URL` | PostgreSQL connection string |
   | `JWT_ACCESS_SECRET` | **Generate a fresh one.** Do not reuse the development value |
   | `APP_BASE_URL` | Public HTTPS URL, e.g. `https://crm.example.com` — used in password-reset emails |
   | `COOKIE_DOMAIN` | Your domain, or leave blank for a host-only cookie |
   | `NODE_ENV` | `production` |
   | `SMTP_*` | Outbound mail |
   | `AWS_*`, `S3_BUCKET_NAME` | Attachment storage |

3. Run it once by hand to confirm it starts cleanly:

   ```cmd
   cd C:\apps\skythings-api
   start-api.cmd
   ```

   Then from the same machine: `curl http://127.0.0.1:3000/api/auth/tenant/login`
   should answer (a 4xx is fine — it proves the process is listening).

4. Install it as a Windows service so it survives reboots. With
   [NSSM](https://nssm.cc/):

   ```cmd
   nssm install SkyThingsApi "C:\apps\skythings-api\start-api.cmd"
   nssm set SkyThingsApi AppDirectory "C:\apps\skythings-api"
   nssm set SkyThingsApi Start SERVICE_AUTO_START
   nssm start SkyThingsApi
   ```

   The API binds to `127.0.0.1` only, so it is not reachable from outside the
   machine except through IIS. Keep it that way.

---

## Deploy the site

1. Create an IIS site whose **physical path** is the `web/` folder.
2. Bind **https** with your certificate. (See gotcha 1 above.)
3. `web.config` ships inside `web/` — no manual IIS configuration beyond the
   bindings and the ARR server setting.
4. Give the app pool identity read access to the folder. The pool does **not**
   need to run as an administrator; `ApplicationPoolIdentity` is sufficient.

### What `web.config` does

- Rewrites `/api/*` to `http://127.0.0.1:3000/api/*`.
- Falls back to `index.html` for Angular deep links, but only when the path is not
  a real file or directory — so hashed bundles still resolve.
- Raises the upload limit to 100 MB (IIS defaults to ~30 MB, which rejects larger
  attachments with a `404.13` before they reach the API).
- Caches hashed bundles for a year and forbids caching `index.html`, so a
  deployment takes effect immediately instead of leaving browsers pointed at
  bundles that no longer exist.

---

## Database

The build does not touch the database. Two steps, **in this order**, before the new
API is started:

### 1. Migrations

`db/` in the bundle carries every migration plus a runner, so no repo checkout is
needed on the server. From the `db/` folder:

```cmd
set DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DBNAME
node apply-migrations.mjs --dry-run    REM list what would run
node apply-migrations.mjs              REM apply it
```

Each migration runs in its own transaction; a failure rolls that one back and stops,
leaving the earlier ones applied. Re-running is safe — anything already recorded is
skipped.

> Use this rather than `drizzle-kit migrate`, which hangs on this schema. The runner
> writes the same `drizzle.__drizzle_migrations` ledger, so the two remain
> interchangeable.

If it warns that migrations are **older than the newest applied** one, the database
was migrated out of order at some point. Stop and look before applying — a migration
from behind the high-water mark can fail on objects a later one already created.

### 2. Seed

```bash
npm run db:seed        # idempotent: inserts only missing permissions/roles
```

Run `db:seed` after **every** deployment that adds permissions — new permission
codes are inserted and granted to the Tenant Admin role by that script. Skipping it
is why a newly shipped screen 403s for the administrator.

### What this release needs

Migrations **0055–0059** and a re-seed. They add:

| Migration | Adds |
|---|---|
| 0055 | Quotation revisions, negotiations, proposals |
| 0056 | 30 sale-order document fields, quotation terms blocks |
| 0057 | Negotiation submitted/accepted timestamps |
| 0058 | Document templates + template versions |
| 0059 | `template_version_id` on quotations, sale orders, invoices |

The re-seed registers the seven `DOC_TEMPLATE_*` permissions. Without it, Template
Configuration 403s even for the tenant administrator.

---

## Verifying a deployment

In order — each step rules out a different layer:

1. `https://your-host/` returns the login page (IIS + static files).
2. `https://your-host/api/auth/tenant/login` responds rather than 404ing
   (ARR proxy + Node service).
3. Log in. If the page bounces back to login, the cookie was rejected — check
   HTTPS and `COOKIE_DOMAIN`.
4. Navigate to a deep link and press F5, e.g. `https://your-host/sales/price-lists`.
   A 404 here means the SPA fallback rule is not matching.
5. Upload an attachment over ~30 MB to confirm the request limit.

---

## Updating

- **Front end only:** replace the contents of `web/`, keeping `web.config`.
  No restart needed.
- **API:** stop the service, replace `api/` (keep your `.env`), start it again.
- **Both:** do the API first, then the front end, so the newly served bundle never
  calls an endpoint the old server lacks.
