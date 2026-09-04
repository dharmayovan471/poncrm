import { sql } from 'drizzle-orm';
import { boolean, date, index, integer, numeric, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.schema';

/**
 * Currencies a tenant transacts in. Exactly one is the base currency — the one
 * every reporting total is expressed in — enforced by a partial unique index
 * rather than application code, so two base currencies are unrepresentable.
 */
export const currencies = pgTable(
  'currencies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    /** ISO 4217, e.g. INR, USD. */
    code: varchar('code', { length: 3 }).notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    symbol: varchar('symbol', { length: 10 }),
    /** Minor units — 2 for most, 0 for JPY, 3 for KWD. Drives rounding on display. */
    decimalPlaces: integer('decimal_places').default(2).notNull(),
    isBaseCurrency: boolean('is_base_currency').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('currencies_tenant_id_idx').on(table.tenantId),
    /**
     * Partial on the live rows: a soft-deleted currency must release its code.
     * ISO codes are a fixed, small set — permanently burning USD because
     * someone once deleted it is not a tradeoff worth making.
     */
    uniqueIndex('currencies_tenant_code_idx')
      .on(table.tenantId, table.code)
      .where(sql`${table.deletedAt} is null`),
    /**
     * At most one base currency per tenant. A partial index is the only way to
     * say "unique among the rows where this is true" — a plain unique index on
     * (tenant_id, is_base_currency) would also forbid a second non-base one.
     */
    uniqueIndex('currencies_tenant_base_idx')
      .on(table.tenantId)
      .where(sql`${table.isBaseCurrency} = true and ${table.deletedAt} is null`),
  ],
);

/**
 * Rate history, one row per (from, to, date).
 *
 * Rates are stored, never derived on the fly: a purchase recorded last March
 * has to keep converting at last March's rate for the rest of time, so the
 * rate that applied on a date is a fact to look up, not a calculation.
 */
export const exchangeRates = pgTable(
  'exchange_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    fromCurrencyId: uuid('from_currency_id')
      .notNull()
      .references(() => currencies.id),
    toCurrencyId: uuid('to_currency_id')
      .notNull()
      .references(() => currencies.id),
    /** Units of `to` per one unit of `from`. High scale — some pairs need it. */
    rate: numeric('rate', { precision: 18, scale: 8 }).notNull(),
    /** The rate applies from this date until a later one supersedes it. */
    effectiveDate: date('effective_date').notNull(),
    source: varchar('source', { length: 100 }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('exchange_rates_tenant_id_idx').on(table.tenantId),
    uniqueIndex('exchange_rates_pair_date_idx').on(table.tenantId, table.fromCurrencyId, table.toCurrencyId, table.effectiveDate),
    /** The lookup is always "latest rate for this pair on or before a date". */
    index('exchange_rates_lookup_idx').on(table.tenantId, table.fromCurrencyId, table.toCurrencyId, table.effectiveDate),
  ],
);

/**
 * Payment terms as a master rather than the free-text list the PO form used.
 * `days` is what makes a due date computable from an invoice date.
 */
export const paymentTermsMaster = pgTable(
  'payment_terms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    /** Credit days from the invoice date; 0 means due immediately. */
    days: integer('days').default(0).notNull(),
    description: varchar('description', { length: 500 }),
    isActive: boolean('is_active').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('payment_terms_tenant_id_idx').on(table.tenantId),
    uniqueIndex('payment_terms_tenant_code_idx')
      .on(table.tenantId, table.code)
      .where(sql`${table.deletedAt} is null`),
  ],
);
