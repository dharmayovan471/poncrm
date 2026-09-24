import { sql } from 'drizzle-orm';
import { index, jsonb, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/**
 * A named, replayable set of dashboard filters (spec: "Lead & CRM Dashboard —
 * Filter Enhancement", §6 "Save Filter").
 *
 * Private to the user who saved it — this is a personal shortcut, not a
 * tenant-wide view, so it carries no permission gate beyond being signed in.
 * `dashboardKey` lets one table serve every dashboard that grows this feature
 * (`LEAD_DASHBOARD`, `CRM_DASHBOARD` today) without a schema change later.
 * `filters` is the exact query-object the dashboard was showing when saved,
 * replayed verbatim on load — never re-interpreted against whatever the
 * filter schema looks like by the time it is opened again.
 */
export const savedDashboardFilters = pgTable(
  'saved_dashboard_filters',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),

    dashboardKey: varchar('dashboard_key', { length: 50 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    filters: jsonb('filters').notNull(),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('saved_dashboard_filters_user_idx').on(table.tenantId, table.userId, table.dashboardKey),
    // One name per user per dashboard — saving over an existing name replaces
    // it rather than accumulating "My View", "My View", "My View".
    uniqueIndex('saved_dashboard_filters_name_idx')
      .on(table.tenantId, table.userId, table.dashboardKey, table.name)
      .where(sql`deleted_at is null`),
  ],
);
