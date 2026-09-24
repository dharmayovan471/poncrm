import { boolean, date, index, numeric, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { customers } from './crm-customers.schema';
import { currencies } from './currency.schema';
import { products } from './product-masters.schema';
import { tenants } from './tenants.schema';

/**
 * A named set of prices — "Export 2026", "Distributor Tier 1", a dated
 * contract schedule. Assigned to customers via `customers.priceListId`; the
 * list marked `isDefault` applies to everyone with no list of their own.
 *
 * `validFrom`/`validTo` are what make a dated contract expressible: an expired
 * list stops applying on its own rather than needing someone to deactivate it.
 */
export const priceLists = pgTable(
  'price_lists',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    description: text('description'),
    currencyId: uuid('currency_id').references(() => currencies.id),

    validFrom: date('valid_from'),
    validTo: date('valid_to'),
    /** The fallback list for customers with none assigned. At most one per tenant. */
    isDefault: boolean('is_default').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('price_lists_tenant_idx').on(table.tenantId),
    uniqueIndex('price_lists_tenant_code_idx').on(table.tenantId, table.code).where(sql`deleted_at is null`),
    /** Only one default per tenant, enforced here rather than in application code. */
    uniqueIndex('price_lists_tenant_default_idx')
      .on(table.tenantId)
      .where(sql`is_default = true and deleted_at is null`),
  ],
);

/**
 * One product's price within a list.
 *
 * `minQuantity` makes quantity slabs expressible — several rows for the same
 * product, each the price from that quantity upward. Resolution takes the
 * highest `minQuantity` at or below the ordered quantity, so a row of 0 is the
 * base price and 100 is the bulk price.
 */
export const priceListItems = pgTable(
  'price_list_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    priceListId: uuid('price_list_id')
      .notNull()
      .references(() => priceLists.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),

    unitPrice: numeric('unit_price', { precision: 14, scale: 2 }).notNull(),
    minQuantity: numeric('min_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    /** Applied on top of `unitPrice`, for lists expressed as "list price less N%". */
    discountPercent: numeric('discount_percent', { precision: 5, scale: 2 }).default('0').notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('price_list_items_tenant_list_idx').on(table.tenantId, table.priceListId),
    index('price_list_items_tenant_product_idx').on(table.tenantId, table.productId),
    /** One price per product per slab — a duplicate slab would make resolution ambiguous. */
    uniqueIndex('price_list_items_list_product_slab_idx').on(table.priceListId, table.productId, table.minQuantity),
  ],
);

/**
 * A price agreed with ONE customer for ONE product — the top of the
 * precedence chain, overriding whatever list they are on. Dated, so a
 * negotiated price can expire without anyone remembering to remove it.
 */
export const customerSpecialPrices = pgTable(
  'customer_special_prices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),

    unitPrice: numeric('unit_price', { precision: 14, scale: 2 }).notNull(),
    minQuantity: numeric('min_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    validFrom: date('valid_from'),
    validTo: date('valid_to'),
    /** Why this price was agreed — a contract or approval reference. */
    reference: varchar('reference', { length: 150 }),
    isActive: boolean('is_active').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('customer_special_prices_tenant_customer_idx').on(table.tenantId, table.customerId),
    index('customer_special_prices_tenant_product_idx').on(table.tenantId, table.productId),
    uniqueIndex('customer_special_prices_unique_idx')
      .on(table.customerId, table.productId, table.minQuantity)
      .where(sql`deleted_at is null`),
  ],
);
