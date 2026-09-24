import { sql } from 'drizzle-orm';
import { boolean, index, integer, numeric, pgEnum, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/**
 * What a tenant's status/stage row *means* to the engine, independent of what
 * they called it.
 *
 * The whole point of these masters is that a tenant can rename "Converted" to
 * "Closed Won" or add "Awaiting Legal". Business logic cannot key off the
 * label, so every status and stage declares its behaviour. Reports, pipeline
 * maths and the conversion flow read this, never the name.
 */
export const leadBehaviourEnum = pgEnum('lead_behaviour', ['OPEN', 'QUALIFIED', 'CONVERTED', 'LOST', 'UNQUALIFIED']);

/**
 * The one shared "Customer Type" classification for both Leads and
 * Opportunities - NOT the same thing as `customer_types` (the configurable
 * master table an actual `customers` row's own type is drawn from, e.g.
 * "Enterprise"/"SMB"). This is a fixed, deliberately small business
 * classification of how this specific lead/deal relates to a customer, kept
 * identical across both tables so dashboard counts always agree.
 */
export const customerCategoryEnum = pgEnum('customer_category', ['NEW_CUSTOMER', 'EX_CUSTOMER', 'REPEAT_LEAD']);

/* ------------------------------------------------------------------ */
/* Simple masters — code / name / description / active                 */
/* ------------------------------------------------------------------ */

/**
 * Every CRM master repeats this shape. Declared as a factory so the columns,
 * the tenant-scoped partial unique index and the audit trail cannot drift
 * apart between ten tables.
 *
 * The unique index is partial on `deleted_at is null` so a soft-deleted row
 * releases its code — otherwise deleting "Website" would permanently burn the
 * only sensible code for it.
 */
export function masterColumns() {
  return {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    description: varchar('description', { length: 500 }),
    /** Display order in dropdowns and badges; ties break on name. */
    sortOrder: integer('sort_order').default(0).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    /** Seeded rows a tenant may rename but should not be surprised to find. */
    isSystem: boolean('is_system').default(false).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  };
}

export const masterIndexes = (table: { tenantId: unknown; code: unknown; deletedAt: unknown }, prefix: string) => [
  index(`${prefix}_tenant_id_idx`).on(table.tenantId as never),
  uniqueIndex(`${prefix}_tenant_code_idx`)
    .on(table.tenantId as never, table.code as never)
    .where(sql`deleted_at is null`),
];

export const leadSources = pgTable('lead_sources', masterColumns(), (t) => masterIndexes(t, 'lead_sources'));

export const leadTemperatures = pgTable(
  'lead_temperatures',
  { ...masterColumns(), colour: varchar('colour', { length: 20 }) },
  (t) => masterIndexes(t, 'lead_temperatures'),
);

export const customerTypes = pgTable('customer_types', masterColumns(), (t) => masterIndexes(t, 'customer_types'));

export const industries = pgTable('industries', masterColumns(), (t) => masterIndexes(t, 'industries'));

/**
 * Where the customer comes from — Government, Private, Export.
 *
 * Separate from Customer Type because they answer different questions: origin
 * is who is ultimately paying, type is what kind of body they are. A DPSU and
 * a triservice unit are both Government in origin but very different to sell
 * to.
 */
export const customerOrigins = pgTable('customer_origins', masterColumns(), (t) => masterIndexes(t, 'customer_origins'));

/**
 * The sector a customer sits in — BEL, HAL, ECIL, AF and so on.
 *
 * Narrower than Industry: a tenant selling into defence needs to separate the
 * units inside it, which a generic industry list cannot express.
 */
export const customerSectors = pgTable('customer_sectors', masterColumns(), (t) => masterIndexes(t, 'customer_sectors'));

export const activityTypes = pgTable('activity_types', masterColumns(), (t) => masterIndexes(t, 'activity_types'));

export const opportunityOutcomeEnum = pgEnum('opportunity_outcome', ['LOST', 'WON']);

/**
 * Despite the table name, this now covers both outcomes — `outcomeType`
 * defaults to `LOST` so every existing row keeps its current meaning
 * unchanged; a tenant can add `WON` rows too rather than needing a second
 * table (the spec's "Opportunity Won Reason" substituted onto this one,
 * additively).
 */
export const lostReasons = pgTable(
  'lost_reasons',
  { ...masterColumns(), outcomeType: opportunityOutcomeEnum('outcome_type').default('LOST').notNull() },
  (t) => masterIndexes(t, 'lost_reasons'),
);

/** Software / Hardware / Service / AMC / Subscription / etc. — drives which Question Template loads for a Lead/Opportunity requirement line before a specific Product is known. */
export const productTypes = pgTable('product_types', masterColumns(), (t) => masterIndexes(t, 'product_types'));

/* ------------------------------------------------------------------ */
/* Masters with behaviour or maths attached                            */
/* ------------------------------------------------------------------ */

/**
 * Lead status. `behaviour` is what the application reads; `name` is what the
 * user sees. Exactly one row per tenant carries `isDefault` — the status a
 * newly captured lead starts in.
 */
export const leadStatuses = pgTable(
  'lead_statuses',
  {
    ...masterColumns(),
    behaviour: leadBehaviourEnum('behaviour').default('OPEN').notNull(),
    colour: varchar('colour', { length: 20 }),
    isDefault: boolean('is_default').default(false).notNull(),
  },
  (table) => [
    ...masterIndexes(table, 'lead_statuses'),
    index('lead_statuses_tenant_behaviour_idx').on(table.tenantId, table.behaviour),
    /** At most one default status per tenant, enforced by the database. */
    uniqueIndex('lead_statuses_tenant_default_idx')
      .on(table.tenantId)
      .where(sql`is_default = true and deleted_at is null`),
  ],
);

/**
 * Pipeline stage. `probabilityPercent` drives weighted pipeline value
 * (value × probability), so it is numeric rather than free text and is
 * constrained to 0–100 in validation.
 */
export const leadStages = pgTable(
  'lead_stages',
  {
    ...masterColumns(),
    behaviour: leadBehaviourEnum('behaviour').default('OPEN').notNull(),
    probabilityPercent: numeric('probability_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    colour: varchar('colour', { length: 20 }),
    isDefault: boolean('is_default').default(false).notNull(),
  },
  (table) => [
    ...masterIndexes(table, 'lead_stages'),
    index('lead_stages_tenant_sequence_idx').on(table.tenantId, table.sortOrder),
    uniqueIndex('lead_stages_tenant_default_idx')
      .on(table.tenantId)
      .where(sql`is_default = true and deleted_at is null`),
  ],
);

export const territories = pgTable(
  'territories',
  {
    ...masterColumns(),
    region: varchar('region', { length: 100 }),
    managerId: uuid('manager_id').references(() => users.id),
  },
  (t) => masterIndexes(t, 'territories'),
);

export const salesTeams = pgTable(
  'sales_teams',
  {
    ...masterColumns(),
    managerId: uuid('manager_id').references(() => users.id),
    territoryId: uuid('territory_id').references(() => territories.id),
  },
  (t) => masterIndexes(t, 'sales_teams'),
);

/**
 * Team membership. A join table rather than an array column so a salesperson
 * can be filtered, counted and reported on without unnesting.
 */
export const salesTeamMembers = pgTable(
  'sales_team_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    salesTeamId: uuid('sales_team_id')
      .notNull()
      .references(() => salesTeams.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    isLead: boolean('is_lead').default(false).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('sales_team_members_tenant_id_idx').on(table.tenantId),
    index('sales_team_members_team_idx').on(table.salesTeamId),
    /** One membership row per person per team. */
    uniqueIndex('sales_team_members_team_user_idx').on(table.salesTeamId, table.userId),
  ],
);
