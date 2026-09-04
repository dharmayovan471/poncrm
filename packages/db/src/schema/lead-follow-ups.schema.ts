import { date, index, pgEnum, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.schema';
import { leads } from './leads.schema';
import { opportunities } from './opportunities.schema';
import { users } from './users.schema';

export const followUpStatusEnum = pgEnum('follow_up_status', ['PENDING', 'COMPLETED', 'RESCHEDULED', 'CANCELLED']);
export const followUpTypeEnum = pgEnum('follow_up_type', [
  'CALL', 'EMAIL', 'VISIT',
  'MEETING', 'WHATSAPP', 'DEMO', 'SITE_VISIT',
  'TECHNICAL_DISCUSSION', 'COMMERCIAL_DISCUSSION', 'PROPOSAL', 'FOLLOW_UP', 'OTHER',
]);

export const leadFollowUps = pgTable(
  'lead_follow_ups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    // At most one is set — enforced in Zod, the same discipline as `tasks`
    // and `product_requirements`. A follow-up scheduled before any
    // opportunity exists lives on the lead; once in the pipeline, later
    // follow-ups can be logged against the opportunity instead.
    leadId: uuid('lead_id').references(() => leads.id),
    opportunityId: uuid('opportunity_id').references(() => opportunities.id),

    followUpDate: date('follow_up_date').notNull(),
    followUpTime: varchar('follow_up_time', { length: 5 }),
    // Defaulted for the backfill of rows created before this column existed;
    // every new follow-up must send one explicitly (see createLeadFollowUpSchema).
    followUpType: followUpTypeEnum('follow_up_type').notNull().default('CALL'),
    remarks: text('remarks'),
    status: followUpStatusEnum('status').default('PENDING').notNull(),
    /** "Next Follow-up By" — a real employee, not a free-typed uuid. */
    assignedTo: uuid('assigned_to').references(() => users.id),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    /** What actually happened — captured on completion, alongside `nextAction`. */
    outcome: text('outcome'),
    /** What to do next — a note, not an auto-created follow-up; scheduling the actual next one is a separate explicit action. */
    nextAction: text('next_action'),
    cancelledReason: varchar('cancelled_reason', { length: 255 }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('lead_follow_ups_tenant_lead_idx').on(table.tenantId, table.leadId),
    index('lead_follow_ups_tenant_opportunity_idx').on(table.tenantId, table.opportunityId),
    index('lead_follow_ups_due_idx').on(table.tenantId, table.followUpDate, table.status),
  ],
);
