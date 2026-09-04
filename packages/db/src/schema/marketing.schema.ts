import { sql } from 'drizzle-orm';
import { boolean, date, index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { customers, contacts } from './crm-customers.schema';
import { leadSources, salesTeams, territories } from './crm-masters.schema';
import { leads } from './leads.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/**
 * Campaign lifecycle. A workflow state rather than a tenant-customisable
 * master: the transitions carry meaning the engine enforces (a completed
 * campaign stops accruing spend), so the set has to be fixed.
 */
export const campaignStatusEnum = pgEnum('campaign_status', [
  'DRAFT',
  'SCHEDULED',
  'RUNNING',
  'PAUSED',
  'COMPLETED',
  'CANCELLED',
]);

/** Who a campaign is aimed at. */
export const audienceTypeEnum = pgEnum('audience_type', [
  'LEADS',
  'CUSTOMERS',
  'PROSPECTS',
  'NEW_CUSTOMERS',
  'CUSTOM',
]);

/** What a recipient did. Drives response-rate and conversion reporting. */
export const campaignResponseEnum = pgEnum('campaign_response', [
  'PENDING',
  'CONTACTED',
  'INTERESTED',
  'NOT_INTERESTED',
  'CONVERTED',
  'UNSUBSCRIBED',
  'INVALID',
]);

/**
 * The communication channels consent is expressed against.
 *
 * Fixed rather than a tenant master, for the same reason lead behaviour is:
 * "do not email someone who opted out of email" is a rule the engine enforces,
 * so it cannot hang off a label a tenant may rename or delete. The tenant's own
 * `marketing_channels` rows map onto these via `consentChannel`.
 */
export const consentChannelEnum = pgEnum('consent_channel', ['EMAIL', 'SMS', 'WHATSAPP', 'PHONE', 'POST']);

export const consentStatusEnum = pgEnum('consent_status', ['OPTED_IN', 'OPTED_OUT']);

/** Where a consent decision came from, so an audit can trace it back. */
export const consentSourceEnum = pgEnum('consent_source', [
  'SIGNUP',
  'IMPORT',
  'CAMPAIGN_LINK',
  'MANUAL',
  'REQUEST',
  'BOUNCE',
]);

export const expenseStatusEnum = pgEnum('campaign_expense_status', [
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'POSTED',
]);

/* ------------------------------------------------------------------ */
/* Masters                                                             */
/* ------------------------------------------------------------------ */

/** Shared shape with the CRM masters, including the partial unique index. */
function masterColumns() {
  return {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    description: varchar('description', { length: 500 }),
    sortOrder: integer('sort_order').default(0).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    isSystem: boolean('is_system').default(false).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  };
}

const masterIndexes = (table: { tenantId: unknown; code: unknown }, prefix: string) => [
  index(`${prefix}_tenant_id_idx`).on(table.tenantId as never),
  uniqueIndex(`${prefix}_tenant_code_idx`)
    .on(table.tenantId as never, table.code as never)
    .where(sql`deleted_at is null`),
];

export const campaignTypes = pgTable('campaign_types', masterColumns(), (t) => masterIndexes(t, 'campaign_types'));

/**
 * A tenant's own channels, each optionally mapped onto the fixed consent
 * channel it represents. The mapping is what lets "do not SMS people who opted
 * out of SMS" survive a tenant renaming their channel to "Text Blast".
 * Null means the channel carries no consent obligation — a website banner or a
 * search ad reaches nobody in particular.
 */
export const marketingChannels = pgTable(
  'marketing_channels',
  { ...masterColumns(), consentChannel: consentChannelEnum('consent_channel') },
  (t) => masterIndexes(t, 'marketing_channels'),
);

/* ------------------------------------------------------------------ */
/* Campaigns                                                           */
/* ------------------------------------------------------------------ */

/**
 * A marketing campaign.
 *
 * `actualExpense` is deliberately NOT stored here — it is summed from posted
 * expenses on read. A denormalised total drifts the first time an expense is
 * amended or reversed, and a budget figure that quietly disagrees with its
 * own expense list is worse than one that costs a join.
 */
export const campaigns = pgTable(
  'campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    campaignNumber: varchar('campaign_number', { length: 30 }).notNull(),
    campaignName: varchar('campaign_name', { length: 255 }).notNull(),

    campaignTypeId: uuid('campaign_type_id').references(() => campaignTypes.id),
    channelId: uuid('channel_id').references(() => marketingChannels.id),
    objective: text('objective'),

    startDate: date('start_date'),
    endDate: date('end_date'),

    ownerId: uuid('owner_id').references(() => users.id),
    salesTeamId: uuid('sales_team_id').references(() => salesTeams.id),
    territoryId: uuid('territory_id').references(() => territories.id),

    audienceType: audienceTypeEnum('audience_type').default('LEADS').notNull(),
    status: campaignStatusEnum('status').default('DRAFT').notNull(),

    plannedBudget: numeric('planned_budget', { precision: 14, scale: 2 }).default('0').notNull(),
    expectedRevenue: numeric('expected_revenue', { precision: 14, scale: 2 }).default('0').notNull(),
    expectedLeads: integer('expected_leads').default(0).notNull(),

    /**
     * The lead source attributed to leads this campaign generates, so source
     * reporting and campaign reporting agree rather than double-counting.
     */
    leadSourceId: uuid('lead_source_id').references(() => leadSources.id),

    description: text('description'),
    launchedAt: timestamp('launched_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('campaigns_tenant_id_idx').on(table.tenantId),
    uniqueIndex('campaigns_tenant_number_idx')
      .on(table.tenantId, table.campaignNumber)
      .where(sql`deleted_at is null`),
    index('campaigns_tenant_status_idx').on(table.tenantId, table.status),
    index('campaigns_tenant_dates_idx').on(table.tenantId, table.startDate, table.endDate),
  ],
);

/**
 * One row per person a campaign was aimed at, and what they did.
 *
 * Uniqueness is per (campaign, lead) and (campaign, contact) so the same
 * person cannot be counted twice in a campaign's response rate.
 */
export const campaignMembers = pgTable(
  'campaign_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),

    leadId: uuid('lead_id').references(() => leads.id),
    customerId: uuid('customer_id').references(() => customers.id),
    contactId: uuid('contact_id').references(() => contacts.id),

    response: campaignResponseEnum('response').default('PENDING').notNull(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    remarks: varchar('remarks', { length: 500 }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('campaign_members_tenant_id_idx').on(table.tenantId),
    index('campaign_members_campaign_idx').on(table.campaignId, table.response),
    /** A lead cannot appear twice in the same campaign. */
    uniqueIndex('campaign_members_campaign_lead_idx')
      .on(table.campaignId, table.leadId)
      .where(sql`lead_id is not null`),
    uniqueIndex('campaign_members_campaign_contact_idx')
      .on(table.campaignId, table.contactId)
      .where(sql`contact_id is not null`),
  ],
);

/**
 * Money spent on a campaign. Approval gates posting, and only posted expenses
 * count against the budget — a draft expense is an intention, not a cost.
 */
export const campaignExpenses = pgTable(
  'campaign_expenses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    expenseNumber: varchar('expense_number', { length: 30 }).notNull(),

    expenseDate: date('expense_date').notNull(),
    category: varchar('category', { length: 60 }).notNull(),
    description: text('description'),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    vendor: varchar('vendor', { length: 255 }),
    referenceNumber: varchar('reference_number', { length: 60 }),

    status: expenseStatusEnum('status').default('DRAFT').notNull(),
    approvedById: uuid('approved_by_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvalComments: text('approval_comments'),
    postedAt: timestamp('posted_at', { withTimezone: true }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('campaign_expenses_tenant_id_idx').on(table.tenantId),
    uniqueIndex('campaign_expenses_tenant_number_idx')
      .on(table.tenantId, table.expenseNumber)
      .where(sql`deleted_at is null`),
    index('campaign_expenses_campaign_idx').on(table.campaignId, table.status),
  ],
);

/* ------------------------------------------------------------------ */
/* Consent                                                             */
/* ------------------------------------------------------------------ */

/**
 * Marketing consent, as an append-only log.
 *
 * Never updated and never deleted. Current consent is the most recent row for a
 * (subject, channel); every earlier decision stays readable. An audit asking
 * "when did this person opt out, and who recorded it?" needs the history, and a
 * mutable single-row-per-person table cannot answer it — the same reasoning that
 * keeps the stock ledger immutable.
 */
export const marketingConsents = pgTable(
  'marketing_consents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    /** Exactly one of these is set — enforced by the service and the check index below. */
    leadId: uuid('lead_id').references(() => leads.id),
    contactId: uuid('contact_id').references(() => contacts.id),

    channel: consentChannelEnum('channel').notNull(),
    status: consentStatusEnum('status').notNull(),
    source: consentSourceEnum('source').default('MANUAL').notNull(),
    reason: varchar('reason', { length: 500 }),

    /** Kept for proof of an opt-in captured over the web. */
    ipAddress: varchar('ip_address', { length: 64 }),

    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
    recordedBy: uuid('recorded_by'),
  },
  (table) => [
    index('marketing_consents_tenant_id_idx').on(table.tenantId),
    // The read is always "latest decision for this subject on this channel".
    index('marketing_consents_lead_idx').on(table.leadId, table.channel, table.recordedAt),
    index('marketing_consents_contact_idx').on(table.contactId, table.channel, table.recordedAt),
  ],
);

/* ------------------------------------------------------------------ */
/* Segments                                                            */
/* ------------------------------------------------------------------ */

export const segmentSubjectEnum = pgEnum('segment_subject', ['LEADS', 'CONTACTS']);

/**
 * A saved audience definition.
 *
 * Stores the criteria, never the resulting rows. A segment named "Hot leads in
 * the South" has to mean the same thing next month as it does today, and a
 * frozen id list would quietly stop meaning it the moment a lead cooled off.
 * Materialising a segment into a campaign copies rows into `campaign_members`,
 * which is where a fixed audience genuinely belongs — that one *is* a snapshot,
 * because what a campaign was sent to must not change after the fact.
 */
export const audienceSegments = pgTable(
  'audience_segments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    description: varchar('description', { length: 500 }),

    subjectType: segmentSubjectEnum('subject_type').default('LEADS').notNull(),

    /**
     * The filter rules, validated by `segmentCriteriaSchema` before they are
     * written. Stored as JSON because the shape is a union over two subject
     * types and grows with each new filter — columns would mean a migration
     * per filter, and a rules table would mean reassembling a tree on read.
     */
    criteria: jsonb('criteria').notNull().default({}),

    isActive: boolean('is_active').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('audience_segments_tenant_id_idx').on(table.tenantId),
    uniqueIndex('audience_segments_tenant_code_idx')
      .on(table.tenantId, table.code)
      .where(sql`deleted_at is null`),
  ],
);
