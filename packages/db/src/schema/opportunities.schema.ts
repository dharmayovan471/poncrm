import { sql } from 'drizzle-orm';
import { date, index, integer, numeric, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { contacts, customerDivisions, customers } from './crm-customers.schema';
import { customerCategoryEnum, industries, leadSources, leadStages, leadTemperatures, lostReasons, salesTeams, territories } from './crm-masters.schema';
import { countries, districts, states } from './geo.schema';
import { leadPriorityEnum, leads } from './leads.schema';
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
    // Same shared new/ex/repeat classification as `leads.customer_category` —
    // carried across automatically when a lead converts to an opportunity.
    customerCategory: customerCategoryEnum('customer_category'),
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

    /*
     * The Lead's own field set, mirrored here.
     *
     * A converted lead has to arrive complete — its company, the person who
     * raised it, where they are and what they asked for are the substance of
     * the enquiry, and previously all of it stopped at the lead. These columns
     * are equally available on a deal raised directly, so the two routes into
     * the pipeline capture exactly the same information.
     */
    companyName: varchar('company_name', { length: 255 }),
    /** Free text, unlike `contactId` — a converted lead may name someone who is not yet a Contact record. */
    contactPerson: varchar('contact_person', { length: 150 }),
    email: varchar('email', { length: 255 }),
    mobile: varchar('mobile', { length: 20 }),
    alternateMobile: varchar('alternate_mobile', { length: 20 }),

    industryId: uuid('industry_id').references(() => industries.id),
    /** @deprecated Superseded by `temperatureId` — see `leadPriorityEnum`. Column kept, unused by app code. */
    priority: leadPriorityEnum('priority'),
    temperatureId: uuid('temperature_id').references(() => leadTemperatures.id),
    /** Plain uuid, matching `leads.campaignId` — marketing.schema already references leads, so a FK here would be circular. */
    campaignId: uuid('campaign_id'),
    productInterest: varchar('product_interest', { length: 255 }),

    // Address — same shape as the Lead's single block.
    addressLine1: varchar('address_line1', { length: 255 }),
    city: varchar('city', { length: 100 }),
    district: varchar('district', { length: 100 }),
    state: varchar('state', { length: 100 }),
    country: varchar('country', { length: 100 }),
    postalCode: varchar('postal_code', { length: 20 }),
    countryId: uuid('country_id').references(() => countries.id),
    stateId: uuid('state_id').references(() => states.id),
    districtId: uuid('district_id').references(() => districts.id),
    latitude: numeric('latitude', { precision: 10, scale: 7 }),
    longitude: numeric('longitude', { precision: 10, scale: 7 }),
    formattedAddress: text('formatted_address'),
    placeId: varchar('place_id', { length: 255 }),

    gstNumber: varchar('gst_number', { length: 15 }),
    panNumber: varchar('pan_number', { length: 10 }),
    qualificationNotes: text('qualification_notes'),

    /** Set when the deal reaches a terminal stage. */
    wonAt: timestamp('won_at', { withTimezone: true }),
    lostAt: timestamp('lost_at', { withTimezone: true }),
    lostReasonId: uuid('lost_reason_id').references(() => lostReasons.id),
    closedValue: numeric('closed_value', { precision: 14, scale: 2 }),

    /**
     * Last time a closed deal was re-opened for the same customer (a repeat
     * requirement against the same enquiry). The deal keeps its number,
     * requirements, follow-ups, stage history and every Sale Order already
     * raised against it — reopening adds to that record, never rewrites it.
     */
    reopenedAt: timestamp('reopened_at', { withTimezone: true }),
    /**
     * The opportunity this one was copied from, when the same requirement is
     * pursued with a different customer. A plain uuid rather than a
     * self-referencing FK, matching the provenance-link convention used by
     * `sale_orders.sourceQuotationId`; the source deal is never modified.
     */
    copiedFromOpportunityId: uuid('copied_from_opportunity_id'),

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
