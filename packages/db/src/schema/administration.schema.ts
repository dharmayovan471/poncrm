import { boolean, index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { masterColumns, masterIndexes } from './crm-masters.schema';
import { roles } from './rbac.schema';
import { tenants } from './tenants.schema';

export const notificationTypes = pgTable('notification_types', masterColumns(), (t) => masterIndexes(t, 'notification_types'));

/**
 * A configurable approval rule: "for this module/document type, orders in
 * this amount band need this approver at this level." Pure configuration —
 * NOT wired into any existing module's approval logic (PO/SO keep their own
 * hardcoded requiredApprovalLevels() for now, per the decision this table
 * exists for future wiring, not to change current behaviour).
 */
export const approvalWorkflowRules = pgTable(
  'approval_workflow_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    module: varchar('module', { length: 50 }).notNull(),
    documentType: varchar('document_type', { length: 50 }).notNull(),
    level: integer('level').notNull(),
    approverRoleId: uuid('approver_role_id').references(() => roles.id),
    minAmount: numeric('min_amount', { precision: 14, scale: 2 }),
    maxAmount: numeric('max_amount', { precision: 14, scale: 2 }),
    condition: text('condition'),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('approval_workflow_rules_tenant_id_idx').on(table.tenantId),
    index('approval_workflow_rules_tenant_module_idx').on(table.tenantId, table.module, table.documentType),
  ],
);

export const templateTypeEnum = pgEnum('template_type', ['EMAIL', 'SMS', 'WHATSAPP', 'NOTIFICATION']);

/** A message template master only — no send engine sits behind it. */
export const templates = pgTable(
  'templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    type: templateTypeEnum('type').notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    subject: varchar('subject', { length: 255 }),
    body: text('body').notNull(),
    /** Placeholder tokens the template body may reference, e.g. ["customerName", "orderNumber"] — documentation only, not enforced. */
    variables: jsonb('variables').$type<string[]>().default([]).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('templates_tenant_id_idx').on(table.tenantId), index('templates_tenant_type_idx').on(table.tenantId, table.type)],
);

/**
 * One row per tenant, tracking only which Setup Wizard step they were last
 * on. Everything else about "setup completion" is computed live from real
 * master data (see setup-progress.service.ts) — this table exists purely so
 * a returning user resumes where they left off, not as a second source of
 * truth for what's configured.
 */
export const tenantSetupState = pgTable('tenant_setup_state', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id),
  lastVisitedStep: varchar('last_visited_step', { length: 50 }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
