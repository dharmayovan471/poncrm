import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgEnum, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { DEFAULT_PREFERENCES, type UserPreferences } from '@pon/shared';
import { tenants } from './tenants.schema';

/** ALL = every warehouse in the tenant; SPECIFIC = only what's listed in warehouse_user_scope. */
export const warehouseAccessModeEnum = pgEnum('warehouse_access_mode', ['ALL', 'SPECIFIC']);

/**
 * Super Admin accounts. Deliberately has NO tenant_id column so a platform
 * user can never be scoped into a tenant by mistake.
 */
export const platformUsers = pgTable('platform_users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  fullName: varchar('full_name', { length: 150 }).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  failedLoginAttempts: integer('failed_login_attempts').default(0).notNull(),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  preferences: jsonb('preferences').$type<UserPreferences>().default(DEFAULT_PREFERENCES).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Tenant users, always scoped to a tenant.
 */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    // Not .unique() at the column level: that would make a soft-deleted
    // account's email permanently unreusable. Uniqueness is enforced below by
    // a partial index scoped to live rows instead.
    email: varchar('email', { length: 255 }).notNull(),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    firstName: varchar('first_name', { length: 100 }).notNull(),
    lastName: varchar('last_name', { length: 100 }).notNull(),
    phone: varchar('phone', { length: 20 }),
    isTenantAdmin: boolean('is_tenant_admin').default(false).notNull(),
    warehouseAccessMode: warehouseAccessModeEnum('warehouse_access_mode').default('ALL').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    failedLoginAttempts: integer('failed_login_attempts').default(0).notNull(),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    preferences: jsonb('preferences').$type<UserPreferences>().default(DEFAULT_PREFERENCES).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('users_tenant_id_idx').on(table.tenantId),
    // Global, not per-tenant: forgot-password resolves an account from an
    // email alone, with no tenant code to narrow the search, so two tenants
    // sharing an email would make that lookup ambiguous.
    uniqueIndex('users_email_idx').on(table.email).where(sql`deleted_at is null`),
  ],
);
