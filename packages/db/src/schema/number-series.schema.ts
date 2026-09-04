import { boolean, integer, jsonb, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { tenants } from './tenants.schema';
import { financialYears } from './financial-years.schema';

/**
 * Gapless per-tenant document numbering. Incremented with a single
 * `UPDATE ... SET next_number = next_number + 1 RETURNING next_number`
 * inside the caller's transaction, so two concurrent posts can never be
 * handed the same number and a rolled-back document releases its number.
 *
 * Deliberately NOT a Postgres sequence: sequences are non-transactional
 * (they keep advancing through a ROLLBACK), which would leave gaps in what
 * are financial documents.
 *
 * `financialYearId` is nullable and additive: every row that predates the
 * Document Number Configuration feature has it NULL and keeps behaving
 * exactly as before (one continuous counter per tenant+docType, forever).
 * A doc type configured for a Yearly reset gets a fresh row per financial
 * year instead — enforced by two partial unique indexes rather than one
 * plain index, since Postgres treats NULLs as distinct values in an
 * ordinary unique index (which would silently allow more than one
 * "continuous" row per tenant+docType).
 */
export const numberSeries = pgTable(
  'number_series',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    /** Matches DOCUMENT_TYPES in @pon/shared, e.g. PURCHASE_ORDER, GRN. */
    docType: varchar('doc_type', { length: 40 }).notNull(),
    /** Set only for a doc type configured with resetType='YEARLY'; NULL means the continuous, tenant+docType-wide counter. */
    financialYearId: uuid('financial_year_id').references(() => financialYears.id),
    prefix: varchar('prefix', { length: 10 }).notNull(),
    nextNumber: integer('next_number').default(1).notNull(),
    padding: integer('padding').default(5).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('number_series_tenant_doc_type_fy_idx')
      .on(table.tenantId, table.docType, table.financialYearId)
      .where(sql`financial_year_id is not null`),
    uniqueIndex('number_series_tenant_doc_type_continuous_idx')
      .on(table.tenantId, table.docType)
      .where(sql`financial_year_id is null`),
  ],
);

/**
 * Admin-configurable numbering rules per tenant+docType — prefix, which
 * segments to include, separator, padding, and reset behaviour. When no row
 * exists (or `isActive` is false) for a docType, `allocateDocumentNumber`
 * falls back to the plain `nextDocumentNumber` behaviour untouched, so this
 * table is purely additive: nothing changes for an unconfigured doc type.
 */
export const documentNumberConfigs = pgTable(
  'document_number_configs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    docType: varchar('doc_type', { length: 40 }).notNull(),
    prefix: varchar('prefix', { length: 20 }).notNull(),
    includeCustomerCode: boolean('include_customer_code').default(false).notNull(),
    includeDivisionCode: boolean('include_division_code').default(false).notNull(),
    includeFinancialYear: boolean('include_financial_year').default(false).notNull(),
    separator: varchar('separator', { length: 3 }).default('/').notNull(),
    startingNumber: integer('starting_number').default(1).notNull(),
    numberPadding: integer('number_padding').default(5).notNull(),
    /** 'YEARLY' | 'CONTINUOUS' — validated by the Zod layer, not a DB enum, to match this codebase's existing convention for small closed sets. */
    resetType: varchar('reset_type', { length: 20 }).default('CONTINUOUS').notNull(),
    /** Ordered component keys, e.g. ['PREFIX','CUSTOMER_CODE','FINANCIAL_YEAR','RUNNING_NUMBER'] — whitelisted by Zod before it ever reaches here. */
    patternComponents: jsonb('pattern_components').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('document_number_configs_tenant_doc_type_idx').on(table.tenantId, table.docType)],
);
