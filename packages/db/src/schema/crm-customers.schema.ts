import { sql } from 'drizzle-orm';
import { boolean, date, index, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { currencies, paymentTermsMaster } from './currency.schema';
import { customerOrigins, customerSectors, customerTypes, industries, territories } from './crm-masters.schema';
import { countries, districts, states } from './geo.schema';
import { leads } from './leads.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

export const customerStatusEnum = pgEnum('customer_status', ['ACTIVE', 'INACTIVE', 'BLOCKED']);
export const contactRoleEnum = pgEnum('contact_role', ['GENERAL', 'COMMERCIAL', 'TECHNICAL']);
export const preferredContactMethodEnum = pgEnum('preferred_contact_method', ['PHONE', 'EMAIL', 'WHATSAPP']);
export const bankAccountTypeEnum = pgEnum('bank_account_type', ['SAVINGS', 'CURRENT', 'OTHER']);

/**
 * A customer in the CRM sense: an account you sell to.
 *
 * Deliberately one identity shared with Sales rather than a CRM-only copy —
 * the spec is explicit that customer data must not be duplicated across
 * modules, and two customer tables is how credit limits and addresses drift
 * apart until nobody knows which is right.
 */
export const customers = pgTable(
  'customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    customerCode: varchar('customer_code', { length: 30 }).notNull(),
    customerName: varchar('customer_name', { length: 255 }).notNull(),
    /** The registered legal entity name, when it differs from the trading name. */
    legalName: varchar('legal_name', { length: 255 }),
    tradeName: varchar('trade_name', { length: 255 }),
    /** Short, memorable, unique-per-tenant handle — e.g. "ABC Engineering Private Limited" -> "ABCENG". */
    shortCode: varchar('short_code', { length: 20 }),

    customerTypeId: uuid('customer_type_id').references(() => customerTypes.id),
    industryId: uuid('industry_id').references(() => industries.id),
    /** Government / Private / Export — who is ultimately paying. */
    originId: uuid('origin_id').references(() => customerOrigins.id),
    /** The unit or segment inside that origin, finer-grained than industry. */
    sectorId: uuid('sector_id').references(() => customerSectors.id),
    companyName: varchar('company_name', { length: 255 }),

    email: varchar('email', { length: 255 }),
    mobile: varchar('mobile', { length: 20 }),
    phone: varchar('phone', { length: 20 }),
    website: varchar('website', { length: 255 }),
    /** Generic/legacy — kept as-is. `gstNumber`/`panNumber` below are the structured, validated fields. */
    taxNumber: varchar('tax_number', { length: 50 }),
    gstNumber: varchar('gst_number', { length: 15 }),
    panNumber: varchar('pan_number', { length: 10 }),

    // Contact Address. `state`/`country` (free text) predate the Country/State
    // masters below and are kept for backward compatibility with existing
    // records and reports; the form now writes `stateId`/`countryId` too, and
    // reads prefer those when present. Never fuzzy-migrated one into the
    // other — that's how a "Karnataka" silently becomes a different row.
    addressLine1: varchar('address_line1', { length: 255 }),
    addressLine2: varchar('address_line2', { length: 255 }),
    city: varchar('city', { length: 100 }),
    district: varchar('district', { length: 100 }),
    state: varchar('state', { length: 100 }),
    country: varchar('country', { length: 100 }),
    postalCode: varchar('postal_code', { length: 20 }),
    countryId: uuid('country_id').references(() => countries.id),
    stateId: uuid('state_id').references(() => states.id),
    addressContactNumber: varchar('address_contact_number', { length: 20 }),
    addressEmail: varchar('address_email', { length: 255 }),
    latitude: numeric('latitude', { precision: 10, scale: 7 }),
    longitude: numeric('longitude', { precision: 10, scale: 7 }),
    formattedAddress: text('formatted_address'),
    /** Google Place ID — populated once the Maps picker is wired to a key; null until then. */
    placeId: varchar('place_id', { length: 255 }),

    // Factory Address — a second, independent address block. Deliberately
    // not a shared `addresses` table: a customer has exactly one of each,
    // never a repeatable list, so inline columns match this codebase's own
    // convention (suppliers/warehouses) better than a normalized join.
    factoryAddressLine1: varchar('factory_address_line1', { length: 255 }),
    factoryAddressLine2: varchar('factory_address_line2', { length: 255 }),
    factoryCity: varchar('factory_city', { length: 100 }),
    factoryDistrict: varchar('factory_district', { length: 100 }),
    factoryCountryId: uuid('factory_country_id').references(() => countries.id),
    factoryStateId: uuid('factory_state_id').references(() => states.id),
    factoryPostalCode: varchar('factory_postal_code', { length: 20 }),
    factoryContactNumber: varchar('factory_contact_number', { length: 20 }),
    factoryEmail: varchar('factory_email', { length: 255 }),
    factoryLatitude: numeric('factory_latitude', { precision: 10, scale: 7 }),
    factoryLongitude: numeric('factory_longitude', { precision: 10, scale: 7 }),
    factoryFormattedAddress: text('factory_formatted_address'),
    factoryPlaceId: varchar('factory_place_id', { length: 255 }),

    territoryId: uuid('territory_id').references(() => territories.id),
    /** The salesperson who owns the account. */
    assignedTo: uuid('assigned_to').references(() => users.id),

    paymentTermId: uuid('payment_term_id').references(() => paymentTermsMaster.id),
    currencyId: uuid('currency_id').references(() => currencies.id),
    /** The price list this customer buys on. Plain uuid, not an FK — pricing.schema imports this file for `customers`, so a reverse reference would be circular. Validated in the service. */
    priceListId: uuid('price_list_id'),
    creditLimit: numeric('credit_limit', { precision: 14, scale: 2 }),

    status: customerStatusEnum('status').default('ACTIVE').notNull(),
    remarks: text('remarks'),

    /** Provenance when the account came from a converted lead. */
    convertedFromLeadId: uuid('converted_from_lead_id').references(() => leads.id),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('customers_tenant_id_idx').on(table.tenantId),
    uniqueIndex('customers_tenant_code_idx')
      .on(table.tenantId, table.customerCode)
      .where(sql`deleted_at is null`),
    uniqueIndex('customers_tenant_short_code_idx')
      .on(table.tenantId, table.shortCode)
      .where(sql`short_code is not null and deleted_at is null`),
    index('customers_tenant_name_idx').on(table.tenantId, table.customerName),
    index('customers_tenant_status_idx').on(table.tenantId, table.status),
    index('customers_tenant_assigned_idx').on(table.tenantId, table.assignedTo),
    index('customers_tenant_territory_idx').on(table.tenantId, table.territoryId),
    /** One account per converted lead — conversion must be idempotent. */
    uniqueIndex('customers_converted_lead_idx')
      .on(table.convertedFromLeadId)
      .where(sql`converted_from_lead_id is not null and deleted_at is null`),
  ],
);

/**
 * People at a customer, or at a lead before any customer account exists —
 * exactly one of `customerId`/`leadId` is set (enforced in Zod, matching the
 * `tasks` precedent). A parent has many contacts; exactly one may be the
 * primary, enforced by a partial unique index rather than by application code.
 */
export const contacts = pgTable(
  'contacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'cascade' }),
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'cascade' }),
    /**
     * A contact held directly on an Opportunity — the deal's own people, before
     * (or without) a Customer account existing. Plain uuid rather than an FK:
     * `opportunities.schema.ts` already imports this file for `contacts`, so a
     * reverse reference would make the two circular. Validated in the service.
     */
    opportunityId: uuid('opportunity_id'),
    /** Optional narrowing of a customer contact to one specific division — still requires `customerId` to be set (service-validated: the division's own customerId must match). Null means "applies broadly", not division-specific. */
    divisionId: uuid('division_id').references(() => customerDivisions.id, { onDelete: 'cascade' }),

    contactName: varchar('contact_name', { length: 150 }).notNull(),
    designation: varchar('designation', { length: 100 }),
    department: varchar('department', { length: 100 }),
    /** Which of the spec's "Commercial Contact" / "Technical Contact" sections this person appears under. */
    contactRole: contactRoleEnum('contact_role').default('GENERAL').notNull(),

    email: varchar('email', { length: 255 }),
    mobile: varchar('mobile', { length: 20 }),
    alternateMobile: varchar('alternate_mobile', { length: 20 }),
    whatsappNumber: varchar('whatsapp_number', { length: 20 }),
    preferredContactMethod: preferredContactMethodEnum('preferred_contact_method'),
    /** Date only — a birthday has no year-specific meaning for reminders. */
    birthday: date('birthday'),

    isPrimary: boolean('is_primary').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    notes: text('notes'),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('contacts_tenant_id_idx').on(table.tenantId),
    index('contacts_customer_idx').on(table.tenantId, table.customerId),
    index('contacts_lead_idx').on(table.tenantId, table.leadId),
    index('contacts_opportunity_idx').on(table.tenantId, table.opportunityId),
    index('contacts_division_idx').on(table.tenantId, table.divisionId),
    index('contacts_tenant_email_idx').on(table.tenantId, table.email),
    /** At most one primary contact per customer, separately at most one per lead, and separately at most one per division. */
    /** Excludes division-scoped contacts — those compete in their own division's primary pool (`contacts_division_primary_idx`) instead, so each division can have its own primary independent of the customer's overall one. */
    uniqueIndex('contacts_customer_primary_idx')
      .on(table.customerId)
      .where(sql`is_primary = true and deleted_at is null and customer_id is not null and division_id is null`),
    uniqueIndex('contacts_lead_primary_idx')
      .on(table.leadId)
      .where(sql`is_primary = true and deleted_at is null and lead_id is not null`),
    /** An opportunity's own contacts compete in their own primary pool, exactly as a lead's do. */
    uniqueIndex('contacts_opportunity_primary_idx')
      .on(table.opportunityId)
      .where(sql`is_primary = true and deleted_at is null and opportunity_id is not null`),
    uniqueIndex('contacts_division_primary_idx')
      .on(table.divisionId)
      .where(sql`is_primary = true and deleted_at is null and division_id is not null`),
  ],
);

/**
 * A location/branch/unit belonging to one Customer — "Bharat Electronics"
 * stays one Customer record with several Divisions (Chennai, Bangalore,
 * Kolkata), rather than one Customer per location. Mirrors Customer's own
 * Contact-Address shape exactly. No `primaryContactId` column here, on
 * purpose — Customer itself has none either; a division's primary contact
 * is derived the same way Customer's is, via `contacts.isPrimary` scoped to
 * this division (see `contacts.divisionId` below).
 */
export const customerDivisions = pgTable(
  'customer_divisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),

    divisionCode: varchar('division_code', { length: 20 }).notNull(),
    divisionName: varchar('division_name', { length: 150 }).notNull(),
    /** Free text (Branch/Unit/Location) — no fixed list was specified, not worth a new master table for. */
    divisionType: varchar('division_type', { length: 50 }),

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

    contactNumber: varchar('contact_number', { length: 20 }),
    email: varchar('email', { length: 255 }),

    isActive: boolean('is_active').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('customer_divisions_tenant_customer_idx').on(table.tenantId, table.customerId),
    /** Unique per customer, not tenant-wide — two different customers may each have their own "Chennai" division code. */
    uniqueIndex('customer_divisions_customer_code_idx')
      .on(table.customerId, table.divisionCode)
      .where(sql`deleted_at is null`),
  ],
);

/**
 * A customer's bank account(s). RBAC-gated at the route level — a viewer
 * without the "manage" right sees the account number masked, never in full.
 */
export const customerBankDetails = pgTable(
  'customer_bank_details',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),

    bankName: varchar('bank_name', { length: 150 }).notNull(),
    branch: varchar('branch', { length: 150 }),
    accountName: varchar('account_name', { length: 150 }),
    accountNumber: varchar('account_number', { length: 50 }).notNull(),
    ifsc: varchar('ifsc', { length: 20 }),
    swift: varchar('swift', { length: 20 }),
    accountType: bankAccountTypeEnum('account_type').default('CURRENT').notNull(),
    upi: varchar('upi', { length: 100 }),

    isPrimary: boolean('is_primary').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('customer_bank_details_tenant_customer_idx').on(table.tenantId, table.customerId),
    uniqueIndex('customer_bank_details_primary_idx')
      .on(table.customerId)
      .where(sql`is_primary = true and deleted_at is null`),
  ],
);
