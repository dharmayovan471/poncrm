import { index, pgEnum, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.schema';
import { leads } from './leads.schema';

export const activityTypeEnum = pgEnum('activity_type', ['CALL', 'MEETING', 'EMAIL', 'TASK']);

export const leadActivities = pgTable(
  'lead_activities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    leadId: uuid('lead_id')
      .notNull()
      .references(() => leads.id),
    type: activityTypeEnum('type').notNull(),
    subject: varchar('subject', { length: 255 }).notNull(),
    description: text('description'),
    activityDate: timestamp('activity_date', { withTimezone: true }).defaultNow().notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('lead_activities_tenant_lead_idx').on(table.tenantId, table.leadId)],
);
