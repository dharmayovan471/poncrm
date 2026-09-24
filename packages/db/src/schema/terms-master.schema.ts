import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { TermLine } from './sales.schema';
import { tenants } from './tenants.schema';

export const termsSetKindEnum = pgEnum('terms_set_kind', ['STANDARD', 'SPECIAL']);

/**
 * A reusable Terms & Conditions set.
 *
 * STANDARD sets hold the numbered boilerplate clause list printed at the foot
 * of a quotation; SPECIAL sets hold the label:value block (M.O.Q., F.O.B.,
 * Payment Term, …). Both exist so the same wording is not retyped on every
 * document — but a document that uses one **copies** the text onto itself
 * (see `quotations.standardTerms`/`specialTerms`) rather than pointing at this
 * row, so amending a set here never silently rewrites the terms on a
 * quotation already in a customer's hands.
 *
 * `documentType` scopes a set to where it belongs ('SALES_QUOTATION',
 * 'SALE_ORDER', …), matching the DOCUMENT_TYPES vocabulary already used by
 * the numbering engine rather than inventing a second one.
 */
export const termsSets = pgTable(
  'terms_sets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    kind: termsSetKindEnum('kind').notNull(),
    documentType: varchar('document_type', { length: 40 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    description: text('description'),

    /** STANDARD: the ordered clause list. Empty for a SPECIAL set. */
    clauses: jsonb('clauses').$type<string[]>().default([]).notNull(),
    /** SPECIAL: the ordered label:value lines. Empty for a STANDARD set. */
    terms: jsonb('terms').$type<TermLine[]>().default([]).notNull(),

    /** Offered first, and applied automatically to a new document of this type. At most one default per tenant + kind + documentType. */
    isDefault: boolean('is_default').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('terms_sets_tenant_idx').on(table.tenantId),
    index('terms_sets_tenant_doc_idx').on(table.tenantId, table.documentType, table.kind),
    uniqueIndex('terms_sets_tenant_name_idx').on(table.tenantId, table.kind, table.documentType, table.name).where(sql`deleted_at is null`),
    /** Enforced here rather than in application code, same as price_lists' default. */
    uniqueIndex('terms_sets_default_idx')
      .on(table.tenantId, table.kind, table.documentType)
      .where(sql`is_default = true and deleted_at is null`),
  ],
);
