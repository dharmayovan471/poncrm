import { boolean, index, integer, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { masterColumns, masterIndexes } from './crm-masters.schema';
import { tenants } from './tenants.schema';

export const supplierStatusEnum = pgEnum('supplier_status', ['ACTIVE', 'INACTIVE', 'BLOCKED']);

/** Setup-Master lookups — classification only, not wired into any existing status flow or validation. */
export const purchaseRequestTypes = pgTable('purchase_request_types', masterColumns(), (t) => masterIndexes(t, 'purchase_request_types'));
export const grnTypes = pgTable('grn_types', masterColumns(), (t) => masterIndexes(t, 'grn_types'));
export const purchaseInvoiceTypes = pgTable('purchase_invoice_types', masterColumns(), (t) => masterIndexes(t, 'purchase_invoice_types'));

/** Lookup master: how suppliers are grouped commercially (e.g. Raw Material, Services). */
export const supplierCategories = pgTable(
  'supplier_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    description: varchar('description', { length: 500 }),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('supplier_categories_tenant_id_idx').on(table.tenantId),
    uniqueIndex('supplier_categories_tenant_code_idx').on(table.tenantId, table.code),
  ],
);

/** Lookup master: the nature of the relationship (e.g. Manufacturer, Distributor, Importer). */
export const supplierTypes = pgTable(
  'supplier_types',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    description: varchar('description', { length: 500 }),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('supplier_types_tenant_id_idx').on(table.tenantId),
    uniqueIndex('supplier_types_tenant_code_idx').on(table.tenantId, table.code),
  ],
);

export const suppliers = pgTable(
  'suppliers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    // Basic
    supplierCode: varchar('supplier_code', { length: 30 }).notNull(),
    supplierName: varchar('supplier_name', { length: 200 }).notNull(),
    supplierTypeId: uuid('supplier_type_id').references(() => supplierTypes.id),
    supplierCategoryId: uuid('supplier_category_id').references(() => supplierCategories.id),
    contactPerson: varchar('contact_person', { length: 150 }),
    email: varchar('email', { length: 255 }),
    mobile: varchar('mobile', { length: 20 }),
    alternateMobile: varchar('alternate_mobile', { length: 20 }),
    website: varchar('website', { length: 255 }),

    // Address
    addressLine1: varchar('address_line1', { length: 255 }),
    addressLine2: varchar('address_line2', { length: 255 }),
    country: varchar('country', { length: 100 }),
    state: varchar('state', { length: 100 }),
    city: varchar('city', { length: 100 }),
    postalCode: varchar('postal_code', { length: 20 }),

    // Tax
    gstNumber: varchar('gst_number', { length: 30 }),
    panNumber: varchar('pan_number', { length: 30 }),
    taxCategory: varchar('tax_category', { length: 50 }),

    // Commercial
    currency: varchar('currency', { length: 3 }).default('INR'),
    paymentTerms: varchar('payment_terms', { length: 50 }),
    creditDays: integer('credit_days').default(0),
    creditLimit: numeric('credit_limit', { precision: 14, scale: 2 }).default('0'),
    priceList: varchar('price_list', { length: 100 }),

    // Bank
    bankName: varchar('bank_name', { length: 150 }),
    bankAccountNumber: varchar('bank_account_number', { length: 50 }),
    bankIfscSwift: varchar('bank_ifsc_swift', { length: 30 }),
    bankBranch: varchar('bank_branch', { length: 150 }),

    status: supplierStatusEnum('status').default('ACTIVE').notNull(),
    remarks: text('remarks'),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('suppliers_tenant_id_idx').on(table.tenantId),
    uniqueIndex('suppliers_tenant_supplier_code_idx').on(table.tenantId, table.supplierCode),
    index('suppliers_tenant_status_idx').on(table.tenantId, table.status),
    index('suppliers_tenant_name_idx').on(table.tenantId, table.supplierName),
    index('suppliers_tenant_gst_idx').on(table.tenantId, table.gstNumber),
  ],
);
