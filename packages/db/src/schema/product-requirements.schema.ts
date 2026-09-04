import { bigint, boolean, date, index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { isNull, sql } from 'drizzle-orm';
import { leads } from './leads.schema';
import { opportunities } from './opportunities.schema';
import { products, uoms } from './product-masters.schema';
import { productTypes } from './crm-masters.schema';
import { tenants } from './tenants.schema';

export const feasibilityStatusEnum = pgEnum('feasibility_status', [
  'NOT_STARTED',
  'IN_REVIEW',
  'INFO_REQUIRED',
  'FEASIBLE',
  'PARTIALLY_FEASIBLE',
  'NOT_FEASIBLE',
  'APPROVED',
]);

export const questionTypeEnum = pgEnum('question_type', [
  'TEXT',
  'TEXTAREA',
  'NUMBER',
  'DECIMAL',
  'YES_NO',
  'DROPDOWN',
  'MULTISELECT',
  'DATE',
  'FILE_UPLOAD',
  'RADIO',
  'DATETIME',
]);

export const attachmentScopeEnum = pgEnum('attachment_scope', ['COMMON', 'PRODUCT', 'QUESTION_ANSWER']);

/**
 * A product (or, before one is known, just a Product Type) a customer wants,
 * attached to a Lead or an Opportunity — never both. Both the lead/opportunity
 * parent AND the product-vs-type target are optional-by-construction: a line
 * may exist as "Product Type: Software" alone, with the specific Product
 * ("School ERP") added later once requirement/feasibility work is done — see
 * `productTypeId`/`productId` below. A Lead/Opportunity with zero rows here at
 * all is still the normal case until "Add Product" is used for the first time.
 */
export const productRequirements = pgTable(
  'product_requirements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    // At most one is set — enforced in Zod, the same discipline as `tasks`.
    leadId: uuid('lead_id').references(() => leads.id),
    opportunityId: uuid('opportunity_id').references(() => opportunities.id),

    // At least one of these two is set — enforced in Zod. `productTypeId` is
    // auto-filled from the product's own `crmProductTypeId` the first time a
    // product is attached (if not already explicit), then never overwritten.
    productTypeId: uuid('product_type_id').references(() => productTypes.id),
    productId: uuid('product_id').references(() => products.id),

    quantity: numeric('quantity', { precision: 14, scale: 2 }),
    /** Salesperson's quoted-before-quotation estimate — `estimatedValue` (× quantity) is computed, not stored. */
    estimatedUnitPrice: numeric('estimated_unit_price', { precision: 14, scale: 2 }),
    uomId: uuid('uom_id').references(() => uoms.id),
    description: text('description'),
    requirementDate: date('requirement_date'),
    remarks: text('remarks'),

    feasibilityStatus: feasibilityStatusEnum('feasibility_status').default('NOT_STARTED').notNull(),
    feasibilityNotes: text('feasibility_notes'),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('product_requirements_tenant_lead_idx').on(table.tenantId, table.leadId),
    index('product_requirements_tenant_opportunity_idx').on(table.tenantId, table.opportunityId),
    index('product_requirements_tenant_product_type_idx').on(table.tenantId, table.productTypeId),
    index('product_requirements_tenant_product_idx').on(table.tenantId, table.productId),
  ],
);

/**
 * A named, admin-managed questionnaire — "Software Requirement Assessment"
 * or "School ERP Requirement Assessment" — attached to EITHER a Product Type
 * (generic, e.g. every Software deal) OR one specific Product (e.g. only
 * School ERP), never both. Two tiers, resolved additively: see
 * `listActiveQuestionsForRequirement` in the service layer. At most one
 * ACTIVE template per parent (either tier), so "Product Type = Software" or
 * "Product = School ERP" can each auto-resolve "the" template without a
 * picker; archiving one does not touch its questions.
 */
export const productQuestionTemplates = pgTable(
  'product_question_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    // Exactly one is set — enforced in Zod, the same discipline as `tasks`.
    productTypeId: uuid('product_type_id').references(() => productTypes.id),
    productId: uuid('product_id').references(() => products.id),

    templateName: varchar('template_name', { length: 150 }).notNull(),
    description: text('description'),
    isActive: boolean('is_active').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('product_question_templates_tenant_product_type_idx').on(table.tenantId, table.productTypeId),
    index('product_question_templates_tenant_product_idx').on(table.tenantId, table.productId),
    uniqueIndex('product_question_templates_tenant_product_type_active_idx')
      .on(table.tenantId, table.productTypeId)
      .where(sql`is_active = true and deleted_at is null and product_type_id is not null`),
    uniqueIndex('product_question_templates_tenant_product_active_idx')
      .on(table.tenantId, table.productId)
      .where(sql`is_active = true and deleted_at is null and product_id is not null`),
  ],
);

/**
 * A tenant-configurable question — "what do we need to ask before we can
 * call this feasible?" Every question belongs to exactly one Question
 * Template; the template's own parent (a Product Type or a specific Product)
 * is where the product-scoping lives, since a Product-Type-level question
 * (e.g. "Number of Users" for every Software deal) has no single product at
 * all. Reused across every Lead/Opportunity requirement line that resolves
 * to this template, answered many times in `product_requirement_answers`.
 */
export const productQuestions = pgTable(
  'product_questions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    templateId: uuid('template_id')
      .notNull()
      .references(() => productQuestionTemplates.id),

    questionCode: varchar('question_code', { length: 30 }).notNull(),
    question: text('question').notNull(),
    questionType: questionTypeEnum('question_type').notNull(),
    /** DROPDOWN / MULTISELECT / RADIO choices: `[{ value, label }]`. Unused otherwise. */
    options: jsonb('options'),
    /** FILE_UPLOAD only: `{ allowMultiple, maxSizeMb, allowedExtensions }`. */
    fileConfig: jsonb('file_config'),
    placeholder: varchar('placeholder', { length: 150 }),
    helpText: varchar('help_text', { length: 500 }),

    isRequired: boolean('is_required').default(false).notNull(),
    displayOrder: integer('display_order').default(0).notNull(),
    isActive: boolean('is_active').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('product_questions_tenant_template_code_idx')
      .on(table.tenantId, table.templateId, table.questionCode)
      .where(isNull(table.deletedAt)),
    index('product_questions_tenant_template_order_idx').on(table.tenantId, table.templateId, table.displayOrder),
  ],
);

/**
 * One row per (requirement line, question) — editable draft answers, not an
 * append-only history like `lead_follow_ups`. Typed columns rather than one
 * JSON blob so required-question checks and reporting stay straightforward;
 * exactly one of the value columns is populated, matching `questionType`.
 */
export const productRequirementAnswers = pgTable(
  'product_requirement_answers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    productRequirementId: uuid('product_requirement_id')
      .notNull()
      .references(() => productRequirements.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => productQuestions.id),

    valueText: text('value_text'),
    valueNumber: numeric('value_number', { precision: 18, scale: 4 }),
    valueDate: date('value_date'),
    /** DATETIME only — `valueDate` is date-only and can't carry a time. */
    valueTimestamp: timestamp('value_timestamp', { withTimezone: true }),
    /** MULTISELECT: array of selected values. */
    valueJson: jsonb('value_json'),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('product_requirement_answers_line_question_idx').on(table.tenantId, table.productRequirementId, table.questionId),
  ],
);

/**
 * The three attachment tiers the CRM spec asked for, in one table rather
 * than three: which FK group is populated is decided by `scope`, the same
 * "at most one parent set" discipline used everywhere else in this file.
 * Files themselves live in S3 — this row is metadata plus the object key,
 * never the bytes.
 */
export const attachments = pgTable(
  'attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    scope: attachmentScopeEnum('scope').notNull(),

    // COMMON -> leadId or opportunityId. PRODUCT -> productRequirementId.
    // QUESTION_ANSWER -> productRequirementId + answerId.
    leadId: uuid('lead_id').references(() => leads.id),
    opportunityId: uuid('opportunity_id').references(() => opportunities.id),
    productRequirementId: uuid('product_requirement_id').references(() => productRequirements.id, { onDelete: 'cascade' }),
    answerId: uuid('answer_id').references(() => productRequirementAnswers.id, { onDelete: 'cascade' }),

    fileName: varchar('file_name', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 150 }),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }),

    /** S3 object key, e.g. `TCP-950869/LD-582850/<uuid>-drawing.pdf`. Null until the upload completes. */
    storageKey: varchar('storage_key', { length: 1024 }),

    uploadedBy: uuid('uploaded_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('attachments_tenant_lead_idx').on(table.tenantId, table.leadId),
    index('attachments_tenant_opportunity_idx').on(table.tenantId, table.opportunityId),
    index('attachments_tenant_requirement_idx').on(table.tenantId, table.productRequirementId),
    index('attachments_tenant_answer_idx').on(table.tenantId, table.answerId),
  ],
);
