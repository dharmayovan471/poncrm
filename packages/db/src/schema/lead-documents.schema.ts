import { index, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.schema';
import { leads } from './leads.schema';
import { opportunities } from './opportunities.schema';

/**
 * Metadata-only for now — file name + external URL, no upload pipeline yet.
 * Belongs to a Lead or an Opportunity, exactly one of the two.
 */
export const leadDocuments = pgTable(
  'lead_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    leadId: uuid('lead_id').references(() => leads.id),
    opportunityId: uuid('opportunity_id').references(() => opportunities.id),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    fileUrl: text('file_url').notNull(),
    uploadedBy: uuid('uploaded_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('lead_documents_tenant_lead_idx').on(table.tenantId, table.leadId),
    index('lead_documents_tenant_opportunity_idx').on(table.tenantId, table.opportunityId),
  ],
);
