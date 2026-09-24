import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.schema';
import { leads } from './leads.schema';
import { opportunities } from './opportunities.schema';

/**
 * Notes on a Lead or on an Opportunity — exactly one parent is set, the same
 * discipline `contacts` and `lead_follow_ups` already use. A deal carries the
 * same note trail a lead does, and conversion moves it across.
 */
export const leadNotes = pgTable(
  'lead_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    leadId: uuid('lead_id').references(() => leads.id),
    opportunityId: uuid('opportunity_id').references(() => opportunities.id),
    note: text('note').notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('lead_notes_tenant_lead_idx').on(table.tenantId, table.leadId),
    index('lead_notes_tenant_opportunity_idx').on(table.tenantId, table.opportunityId),
  ],
);
