import { boolean, date, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { tenants } from './tenants.schema';

/**
 * Tenant-scoped Financial Year master. `description` (e.g. "25-26") is the
 * short code embedded in document numbers — it doubles as the spec's
 * "Short Description" field since every worked example only ever needs one
 * short value, not two independently-typed ones.
 *
 * "At most one current FY per tenant" is enforced at the DB level with the
 * same partial-unique-index technique this schema already uses for
 * `leadStatuses.isDefault` (see product-requirements.schema.ts) rather than
 * left to application code alone.
 */
export const financialYears = pgTable(
  'financial_years',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    name: varchar('name', { length: 50 }).notNull(),
    description: varchar('description', { length: 20 }).notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    isCurrent: boolean('is_current').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('financial_years_tenant_current_idx')
      .on(table.tenantId)
      .where(sql`is_current = true and deleted_at is null`),
    uniqueIndex('financial_years_tenant_description_idx')
      .on(table.tenantId, table.description)
      .where(sql`deleted_at is null`),
  ],
);
