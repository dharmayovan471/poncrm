import { relations } from 'drizzle-orm';
import { date, index, integer, jsonb, pgEnum, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { subscriptionPlans } from './subscription-plans.schema';

export const tenantStatusEnum = pgEnum('tenant_status', ['TRIAL', 'ACTIVE', 'SUSPENDED', 'ARCHIVED']);

export const tenants = pgTable(
  'tenants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantCode: varchar('tenant_code', { length: 30 }).notNull().unique(),
    companyName: varchar('company_name', { length: 255 }).notNull(),
    legalName: varchar('legal_name', { length: 255 }),
    email: varchar('email', { length: 255 }).notNull(),
    mobile: varchar('mobile', { length: 20 }),
    addressLine1: varchar('address_line1', { length: 255 }),
    addressLine2: varchar('address_line2', { length: 255 }),
    country: varchar('country', { length: 100 }),
    state: varchar('state', { length: 100 }),
    city: varchar('city', { length: 100 }),
    postalCode: varchar('postal_code', { length: 20 }),
    taxGstNumber: varchar('tax_gst_number', { length: 50 }),
    panNumber: varchar('pan_number', { length: 10 }),
    /** Printed beside the GST number on outgoing documents. */
    hsnCode: varchar('hsn_code', { length: 20 }),
    /** GeM (Government e-Marketplace) seller registration, printed on documents for PSU/defence customers. */
    gemSellerId: varchar('gem_seller_id', { length: 50 }),
    /** Separate from `mobile` — the switchboard number, often several lines listed together. */
    landline: varchar('landline', { length: 100 }),
    /** The strapline printed under the company name on documents. */
    tagline: varchar('tagline', { length: 255 }),
    currency: varchar('currency', { length: 10 }).default('INR').notNull(),
    timezone: varchar('timezone', { length: 50 }).default('Asia/Kolkata').notNull(),
    subscriptionPlanId: uuid('subscription_plan_id').references(() => subscriptionPlans.id),
    subscriptionStartDate: date('subscription_start_date'),
    subscriptionExpiryDate: date('subscription_expiry_date'),
    status: tenantStatusEnum('status').default('TRIAL').notNull(),
    logoUrl: varchar('logo_url', { length: 1000 }),
    primaryContactName: varchar('primary_contact_name', { length: 150 }),
    primaryContactEmail: varchar('primary_contact_email', { length: 255 }),
    primaryContactPhone: varchar('primary_contact_phone', { length: 20 }),
    maxUsers: integer('max_users').default(10).notNull(),
    enabledModules: jsonb('enabled_modules').$type<string[]>().default(['CRM', 'PURCHASE', 'INVENTORY']).notNull(),
    /**
     * TRADING | MANUFACTURING | BOTH — validated by the Zod layer, not a DB
     * enum, matching this codebase's convention for small closed sets that
     * may grow (see number-series.schema.ts's resetType). Drives which
     * Warehouse Types (Raw Material/WIP) and dashboard sections the UI shows.
     */
    businessType: varchar('business_type', { length: 20 }).default('TRADING').notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('tenants_status_idx').on(table.status),
    index('tenants_subscription_plan_idx').on(table.subscriptionPlanId),
  ],
);

export const tenantsRelations = relations(tenants, ({ one }) => ({
  subscriptionPlan: one(subscriptionPlans, {
    fields: [tenants.subscriptionPlanId],
    references: [subscriptionPlans.id],
  }),
}));
