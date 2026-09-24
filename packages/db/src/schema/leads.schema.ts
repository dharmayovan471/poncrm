import { sql } from 'drizzle-orm';
import { date, index, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import {
  customerCategoryEnum,
  industries,
  leadSources,
  leadStages,
  leadStatuses,
  leadTemperatures,
  lostReasons,
  salesTeams,
  territories,
} from './crm-masters.schema';
import { countries, districts, states } from './geo.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/**
 * @deprecated Priority was standardised away in favour of Temperature
 * (Hot/Warm/Cold), which covers the same "how urgent/important is this"
 * classification without maintaining two overlapping fields. No app code
 * reads or writes this column or type any more — kept only so the existing,
 * nullable `priority` columns on `leads`/`opportunities` don't require a
 * destructive `DROP COLUMN`/`DROP TYPE` migration against real tenant data.
 */
export const leadPriorityEnum = pgEnum('lead_priority', ['LOW', 'MEDIUM', 'HIGH']);

export const leads = pgTable(
  'leads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    leadNumber: varchar('lead_number', { length: 30 }).notNull(),
    leadName: varchar('lead_name', { length: 150 }).notNull(),
    companyName: varchar('company_name', { length: 255 }),
    contactPerson: varchar('contact_person', { length: 150 }),
    email: varchar('email', { length: 255 }),
    mobile: varchar('mobile', { length: 20 }),
    alternateMobile: varchar('alternate_mobile', { length: 20 }),
    // Tenant-customisable classification. A tenant may rename or add rows, so
    // business logic reads the master's `behaviour`, never these labels.
    leadSourceId: uuid('lead_source_id').references(() => leadSources.id),
    leadStatusId: uuid('lead_status_id').references(() => leadStatuses.id),
    leadStageId: uuid('lead_stage_id').references(() => leadStages.id),
    leadTemperatureId: uuid('lead_temperature_id').references(() => leadTemperatures.id),
    /** @deprecated Superseded by `leadTemperatureId` — see `leadPriorityEnum`. Column kept, unused by app code. */
    priority: leadPriorityEnum('priority'),
    industryId: uuid('industry_id').references(() => industries.id),
    territoryId: uuid('territory_id').references(() => territories.id),
    salesTeamId: uuid('sales_team_id').references(() => salesTeams.id),
    lostReasonId: uuid('lost_reason_id').references(() => lostReasons.id),
    /**
     * The campaign that generated this lead. A plain uuid rather than a FK:
     * marketing.schema already references leads (a campaign member points at
     * one), so a reverse FK would make the two schema files circular.
     */
    campaignId: uuid('campaign_id'),
    /**
     * An existing Customer this lead came in against (e.g. a new inquiry from
     * a customer we already sell to), and which of that customer's divisions
     * — both a plain uuid rather than a FK, same reasoning as `campaignId`
     * just above: `crm-customers.schema.ts` already imports `leads` (for
     * `customers.convertedFromLeadId`), so a reverse FK here would make the
     * two schema files circular. Validated in the service layer instead.
     */
    customerId: uuid('customer_id'),
    // The shared new/ex/repeat classification - same enum and column name on
    // `opportunities`, deliberately, so a lead's value carries across on
    // conversion and dashboard counts never disagree.
    customerCategory: customerCategoryEnum('customer_category'),
    divisionId: uuid('division_id'),
    assignedTo: uuid('assigned_to').references(() => users.id),
    productInterest: varchar('product_interest', { length: 255 }),
    expectedValue: numeric('expected_value', { precision: 14, scale: 2 }),
    expectedClosingDate: date('expected_closing_date'),
    addressLine1: varchar('address_line1', { length: 255 }),
    city: varchar('city', { length: 100 }),
    state: varchar('state', { length: 100 }),
    country: varchar('country', { length: 100 }),
    // Tax/business details — same shape as Customer's, since a Lead may
    // carry these before it ever becomes a Customer record.
    gstNumber: varchar('gst_number', { length: 15 }),
    panNumber: varchar('pan_number', { length: 10 }),
    // Location, additive to the free-text address above — mirrors Customer's
    // Contact Address block (one block only; Lead has no Factory Address).
    district: varchar('district', { length: 100 }),
    postalCode: varchar('postal_code', { length: 20 }),
    countryId: uuid('country_id').references(() => countries.id),
    stateId: uuid('state_id').references(() => states.id),
    /** FK counterpart of the free-text `district` above — the cascading Country/State/District dropdown writes here. */
    districtId: uuid('district_id').references(() => districts.id),
    latitude: numeric('latitude', { precision: 10, scale: 7 }),
    longitude: numeric('longitude', { precision: 10, scale: 7 }),
    formattedAddress: text('formatted_address'),
    /** Google Place ID — populated once a Maps picker is wired to a key; null until then. */
    placeId: varchar('place_id', { length: 255 }),
    remarks: text('remarks'),
    qualificationNotes: text('qualification_notes'),
    convertedAt: timestamp('converted_at', { withTimezone: true }),
    convertedBy: uuid('converted_by'),
    convertedValue: numeric('converted_value', { precision: 14, scale: 2 }),
    convertedNotes: text('converted_notes'),
    lostReason: varchar('lost_reason', { length: 255 }),
    lostAt: timestamp('lost_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('leads_tenant_id_idx').on(table.tenantId),
    // Indexes follow the columns that are actually filtered on now.
    index('leads_status_idx').on(table.tenantId, table.leadStatusId),
    index('leads_stage_idx').on(table.tenantId, table.leadStageId),
    index('leads_source_idx').on(table.tenantId, table.leadSourceId),
    index('leads_priority_idx').on(table.tenantId, table.priority),
    index('leads_assigned_to_idx').on(table.assignedTo),
    index('leads_tenant_customer_idx').on(table.tenantId, table.customerId),
    index('leads_tenant_division_idx').on(table.tenantId, table.divisionId),
    // Partial (deleted_at is null), matching opportunities/customers' own
    // number index — otherwise a manually-typed lead number could be
    // permanently blocked by a long-since-deleted lead's old number.
    uniqueIndex('leads_tenant_lead_number_idx').on(table.tenantId, table.leadNumber).where(sql`deleted_at is null`),
    index('leads_tenant_email_idx').on(table.tenantId, table.email),
    index('leads_tenant_mobile_idx').on(table.tenantId, table.mobile),
  ],
);
