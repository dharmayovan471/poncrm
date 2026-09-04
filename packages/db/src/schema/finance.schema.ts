import { sql } from 'drizzle-orm';
import { type AnyPgColumn, boolean, index, numeric, pgEnum, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { masterColumns, masterIndexes } from './crm-masters.schema';
import { tenants } from './tenants.schema';

/* ------------------------------------------------------------------ */
/* Simple lookup masters — code / name / description / active          */
/* ------------------------------------------------------------------ */

export const accountGroups = pgTable('account_groups', masterColumns(), (t) => masterIndexes(t, 'account_groups'));
export const expenseCategories = pgTable('expense_categories', masterColumns(), (t) => masterIndexes(t, 'expense_categories'));
export const incomeCategories = pgTable('income_categories', masterColumns(), (t) => masterIndexes(t, 'income_categories'));
export const costCenters = pgTable('cost_centers', masterColumns(), (t) => masterIndexes(t, 'cost_centers'));
export const profitCenters = pgTable('profit_centers', masterColumns(), (t) => masterIndexes(t, 'profit_centers'));

/* ------------------------------------------------------------------ */
/* Real entities                                                        */
/* ------------------------------------------------------------------ */

export const accountTypeEnum = pgEnum('account_type', ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE']);

/**
 * The Chart of Accounts master only — a hierarchical code/name/type list.
 * No GL posting engine sits behind it yet; this table exists so other
 * modules have something real to reference later, not to balance books today.
 */
export const chartOfAccounts = pgTable(
  'chart_of_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    accountGroupId: uuid('account_group_id').references(() => accountGroups.id),
    /** A parent account groups its children on a statement — e.g. "Current Assets" over "Cash", "Bank". */
    parentId: uuid('parent_id').references((): AnyPgColumn => chartOfAccounts.id),
    accountType: accountTypeEnum('account_type').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('chart_of_accounts_tenant_id_idx').on(table.tenantId),
    uniqueIndex('chart_of_accounts_tenant_code_idx')
      .on(table.tenantId, table.code)
      .where(sql`deleted_at is null`),
  ],
);

export const tdsRates = pgTable(
  'tds_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    /** The Income Tax Act section this rate applies under, e.g. "194C" — reference only, not enforced. */
    section: varchar('section', { length: 20 }),
    ratePercent: numeric('rate_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('tds_rates_tenant_id_idx').on(table.tenantId)],
);

/** The company's OWN banks — distinct from a customer's/supplier's own bank details, which are fields on their own record. */
export const banks = pgTable(
  'banks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('banks_tenant_id_idx').on(table.tenantId)],
);

export const bankAccounts = pgTable(
  'bank_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    bankId: uuid('bank_id')
      .notNull()
      .references(() => banks.id),
    accountNumber: varchar('account_number', { length: 50 }).notNull(),
    ifsc: varchar('ifsc', { length: 20 }),
    branch: varchar('branch', { length: 150 }),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('bank_accounts_tenant_id_idx').on(table.tenantId), index('bank_accounts_bank_idx').on(table.bankId)],
);
