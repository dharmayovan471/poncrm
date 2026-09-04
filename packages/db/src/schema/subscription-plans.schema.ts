import { boolean, integer, jsonb, numeric, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

export const subscriptionPlans = pgTable('subscription_plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', { length: 50 }).notNull().unique(),
  name: varchar('name', { length: 100 }).notNull(),
  description: varchar('description', { length: 1000 }),
  priceMonthly: numeric('price_monthly', { precision: 12, scale: 2 }),
  priceYearly: numeric('price_yearly', { precision: 12, scale: 2 }),
  maxUsers: integer('max_users').default(10).notNull(),
  maxStorageGb: integer('max_storage_gb').default(5).notNull(),
  enabledModules: jsonb('enabled_modules').$type<string[]>().default([]).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
