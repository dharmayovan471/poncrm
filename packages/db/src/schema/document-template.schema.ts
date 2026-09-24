import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { TemplateDefinition } from '@pon/shared';
import { tenants } from './tenants.schema';

export const templateDocumentTypeEnum = pgEnum('template_document_type', ['PROPOSAL', 'QUOTATION', 'SALE_ORDER', 'INVOICE', 'PAYSLIP']);
export const documentTemplateStatusEnum = pgEnum('document_template_status', ['DRAFT', 'PUBLISHED', 'ARCHIVED']);

/**
 * A printed document layout (spec §13–21).
 *
 * The row here is the template's *identity* — its name, what it prints, whether
 * it is the default. The design itself lives in `document_template_versions`,
 * because §21 requires that editing a template must not retroactively change
 * documents already sent to a customer.
 */
export const documentTemplates = pgTable(
  'document_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    documentType: templateDocumentTypeEnum('document_type').notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    description: text('description'),
    language: varchar('language', { length: 20 }).default('en').notNull(),
    status: documentTemplateStatusEnum('status').default('DRAFT').notNull(),

    /**
     * The version handed to anyone printing this template. Null until the first
     * publish — an unpublished template can be previewed but never printed.
     */
    publishedVersionId: uuid('published_version_id'),
    /** The editable working copy. Always present; may equal the published one's content. */
    draftVersionId: uuid('draft_version_id'),

    /** Offered automatically when generating this document type. One per tenant + type. */
    isDefault: boolean('is_default').default(false).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('document_templates_tenant_idx').on(table.tenantId),
    index('document_templates_tenant_type_idx').on(table.tenantId, table.documentType, table.status),
    uniqueIndex('document_templates_tenant_name_idx')
      .on(table.tenantId, table.documentType, table.name)
      .where(sql`deleted_at is null`),
    /** Enforced in the database, same as price_lists and terms_sets. */
    uniqueIndex('document_templates_default_idx')
      .on(table.tenantId, table.documentType)
      .where(sql`is_default = true and deleted_at is null`),
  ],
);

/**
 * One frozen design of a template (spec §21).
 *
 * A DRAFT row is rewritten in place as the administrator works. Publishing
 * copies it to a new PUBLISHED row with the next version number and opens a
 * fresh draft, so a published version is never edited again — which is what
 * lets a quotation printed months ago be reproduced byte for byte.
 */
export const documentTemplateVersions = pgTable(
  'document_template_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    templateId: uuid('template_id')
      .notNull()
      .references(() => documentTemplates.id),

    /** 0 is the working draft; published versions start at 1 and only increase. */
    versionNumber: integer('version_number').notNull(),
    status: documentTemplateStatusEnum('status').default('DRAFT').notNull(),

    /** The whole design — page, branding, header, footer, styles and ordered sections. */
    definition: jsonb('definition').$type<TemplateDefinition>().notNull(),

    changeNote: varchar('change_note', { length: 300 }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    publishedBy: uuid('published_by'),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('document_template_versions_tenant_idx').on(table.tenantId),
    index('document_template_versions_template_idx').on(table.templateId, table.versionNumber),
    uniqueIndex('document_template_versions_number_idx').on(table.templateId, table.versionNumber),
  ],
);
