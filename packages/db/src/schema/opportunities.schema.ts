import { sql } from 'drizzle-orm';
import { date, index, integer, numeric, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { contacts, customerDivisions, customers } from './crm-customers.schema';
import { leadSources, leadStages, lostReasons, salesTeams, territories } from './crm-masters.schema';
import { leads } from './leads.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/**
 * A deal in the pipeline.
 *
 * `probabilityPercent` is stored on the opportunity rather than read from the
 * stage at report time. The stage supplies the default when the deal moves,
 * but a salesperson may override it for a specific deal — and a historical
 * weighted-pipeline figure has to stay reproducible even after someone edits
 * the stage's default months later.
 */
export const opportunities = pgTable(
  'opportunities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    opportunityNumber: varchar('opportunity_number', { length: 30 }).notNull(),
    opportunityName: varchar('opportunity_name', { length: 255 }).notNull(),

    /** Where the deal came from. Either may be absent early on. */
    leadId: uuid('lead_id').references(() => leads.id),
    customerId: uuid('customer_id').references(() => customers.id),
    /** Which of the customer's divisions/branches this deal belongs to — not required, since not every customer has divisions. */
    divisionId: uuid('division_id').references(() => customerDivisions.id),
    contactId: uuid('contact_id').references(() => contacts.id),

    stageId: uuid('stage_id')
      .notNull()
      .references(() => leadStages.id),
    /** Snapshotted from the stage on entry; editable per deal. */
    probabilityPercent: numeric('probability_percent', { precision: 5, scale: 2 }).default('0').notNull(),

    expectedValue: numeric('expected_value', { precision: 14, scale: 2 }).default('0').notNull(),
    expectedClosingDate: date('expected_closing_date'),

    assignedTo: uuid('assigned_to').references(() => users.id),
    salesTeamId: uuid('sales_team_id').references(() => salesTeams.id),
    territoryId: uuid('territory_id').references(() => territories.id),
    sourceId: uuid('source_id').references(() => leadSources.id),

    /** Set when the deal reaches a terminal stage. */
    wonAt: timestamp('won_at', { withTimezone: true }),
    lostAt: timestamp('lost_at', { withTimezone: true }),
    lostReasonId: uuid('lost_reason_id').references(() => lostReasons.id),
    closedValue: numeric('closed_value', { precision: 14, scale: 2 }),

    remarks: text('remarks'),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('opportunities_tenant_id_idx').on(table.tenantId),
    uniqueIndex('opportunities_tenant_number_idx')
      .on(table.tenantId, table.opportunityNumber)
      .where(sql`deleted_at is null`),
    /** The board groups by stage, so this is the hot path. */
    index('opportunities_tenant_stage_idx').on(table.tenantId, table.stageId),
    index('opportunities_tenant_assigned_idx').on(table.tenantId, table.assignedTo),
    index('opportunities_tenant_customer_idx').on(table.tenantId, table.customerId),
    index('opportunities_tenant_division_idx').on(table.tenantId, table.divisionId),
    index('opportunities_tenant_closing_idx').on(table.tenantId, table.expectedClosingDate),
    /** One opportunity per converted lead, so conversion stays idempotent. */
    uniqueIndex('opportunities_lead_idx')
      .on(table.leadId)
      .where(sql`lead_id is not null and deleted_at is null`),
  ],
);

/**
 * Append-only record of every stage movement.
 *
 * This is what makes "average sales cycle" and "time in stage" answerable —
 * the opportunity row only knows where the deal is now, not how long it sat
 * in Negotiation. Never updated, never deleted.
 */
export const opportunityStageHistory = pgTable(
  'opportunity_stage_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    opportunityId: uuid('opportunity_id')
      .notNull()
      .references(() => opportunities.id, { onDelete: 'cascade' }),

    /** Null on the first row — the deal came from nowhere. */
    fromStageId: uuid('from_stage_id').references(() => leadStages.id),
    toStageId: uuid('to_stage_id')
      .notNull()
      .references(() => leadStages.id),

    /** Probability and value at the moment of the move, so the trail explains past figures. */
    probabilityPercent: numeric('probability_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    expectedValue: numeric('expected_value', { precision: 14, scale: 2 }).default('0').notNull(),

    /** How long the deal sat in the stage it just left. */
    daysInPreviousStage: integer('days_in_previous_stage'),
    comments: text('comments'),

    movedBy: uuid('moved_by').references(() => users.id),
    movedAt: timestamp('moved_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('opportunity_stage_history_tenant_id_idx').on(table.tenantId),
    index('opportunity_stage_history_opportunity_idx').on(table.opportunityId, table.movedAt),
    index('opportunity_stage_history_tenant_stage_idx').on(table.tenantId, table.toStageId),
  ],
);
