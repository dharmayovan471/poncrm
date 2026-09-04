# pon — Multi-Tenant CRM/ERP Platform

Phase 1: Foundation + Super Admin Authentication + Tenant Management.

## Structure

- `apps/web` — Next.js (App Router). Hosts auth pages, public pages, Super Admin SaaS UI, and the entire REST API as route handlers.
- `apps/shell` — Angular. Tenant-facing business application shell (CRM/Sales/etc. land here in later phases).
- `packages/db` — Drizzle ORM schema + Postgres client, shared by `apps/web` only.
- `packages/shared` — Zod validation schemas, shared TypeScript types, and constants, shared by both `apps/web` and `apps/shell`.

## Setup

1. `npm install`
2. Copy `.env.example` to `apps/web/.env.local` and fill in real values (never commit this file — `DATABASE_URL` and all secrets are local-only).
3. `npm run db:push` — creates all tables from the Drizzle schema.
4. `npm run db:seed` — seeds the permission catalog, a default subscription plan, and a bootstrap Super Admin account.
5. `npm run dev:web` (http://localhost:3000) and, in a second terminal, `npm run dev:shell` (http://localhost:4200).

## Notes

- `DATABASE_URL` must come from the environment — never hard-code credentials anywhere in source.
- Tenant scoping is always resolved server-side from the verified JWT (`apps/web/src/server/context/request-context.ts`), never trusted from client-supplied `tenant_id`.
- Every mutating admin action is audit-logged (`audit_logs` table) with before/after values, actor, IP, and user agent.

## Future phases (not built yet)

CRM, Marketing, Sales, Purchase, Inventory, Warehouse, Logistics, HRMS, Payroll, full tenant-level RBAC UI.
