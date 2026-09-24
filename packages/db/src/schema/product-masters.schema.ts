import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { boolean, index, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.schema';
import { masterColumns, masterIndexes, productTypes } from './crm-masters.schema';

export const productTypeEnum = pgEnum('product_type', ['GOODS', 'SERVICE', 'RAW_MATERIAL', 'CONSUMABLE', 'ASSET']);

/** Setup-Master lookup — classification only, not wired into any existing product validation. */
export const productModels = pgTable('product_models', masterColumns(), (t) => masterIndexes(t, 'product_models'));

/**
 * Self-referencing: a sub-category is just a category with a parent. One
 * table rather than two keeps the tree extendable to further levels without
 * another migration.
 */
export const productCategories = pgTable(
  'product_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    parentId: uuid('parent_id').references((): AnyPgColumn => productCategories.id),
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
    index('product_categories_tenant_id_idx').on(table.tenantId),
    uniqueIndex('product_categories_tenant_code_idx').on(table.tenantId, table.code),
    index('product_categories_parent_idx').on(table.parentId),
  ],
);

export const brands = pgTable(
  'brands',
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
    index('brands_tenant_id_idx').on(table.tenantId),
    uniqueIndex('brands_tenant_code_idx').on(table.tenantId, table.code),
  ],
);

/** Unit of Measure, e.g. PCS / KG / BOX. */
export const uoms = pgTable(
  'uoms',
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
    index('uoms_tenant_id_idx').on(table.tenantId),
    uniqueIndex('uoms_tenant_code_idx').on(table.tenantId, table.code),
  ],
);

export const taxGroups = pgTable(
  'tax_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    ratePercent: numeric('rate_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    description: varchar('description', { length: 500 }),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('tax_groups_tenant_id_idx').on(table.tenantId),
    uniqueIndex('tax_groups_tenant_code_idx').on(table.tenantId, table.code),
  ],
);

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    productCode: varchar('product_code', { length: 30 }).notNull(),
    sku: varchar('sku', { length: 50 }).notNull(),
    productName: varchar('product_name', { length: 200 }).notNull(),
    productCategoryId: uuid('product_category_id').references(() => productCategories.id),
    subCategoryId: uuid('sub_category_id').references(() => productCategories.id),
    brandId: uuid('brand_id').references(() => brands.id),
    /** Setup-Master classification only — optional, not read by any existing validation. */
    modelId: uuid('model_id').references(() => productModels.id),
    /** CRM classification (Software/Hardware/AMC/...) — drives Question Template resolution. Distinct from `productType` below, which is Purchase/Inventory's own fixed classification. */
    crmProductTypeId: uuid('crm_product_type_id').references(() => productTypes.id),
    productType: productTypeEnum('product_type').default('GOODS').notNull(),
    description: text('description'),

    // Units. Purchase and sales can transact in different units; conversion
    // factor expresses purchase UOM -> stocking UOM.
    uomId: uuid('uom_id').references(() => uoms.id),
    purchaseUomId: uuid('purchase_uom_id').references(() => uoms.id),
    salesUomId: uuid('sales_uom_id').references(() => uoms.id),
    conversionFactor: numeric('conversion_factor', { precision: 14, scale: 4 }).default('1').notNull(),

    taxGroupId: uuid('tax_group_id').references(() => taxGroups.id),
    hsnSacCode: varchar('hsn_sac_code', { length: 20 }),
    barcode: varchar('barcode', { length: 50 }),
    /**
     * Manufacturer Part Number — the maker's own catalogue number, distinct
     * from `productCode`/`sku` (which are this tenant's internal identifiers).
     * Buyers quote it verbatim, so Lead and Opportunity search match on it.
     */
    mpnNumber: varchar('mpn_number', { length: 100 }),
    imageUrl: varchar('image_url', { length: 500 }),

    minimumStock: numeric('minimum_stock', { precision: 14, scale: 4 }).default('0').notNull(),
    maximumStock: numeric('maximum_stock', { precision: 14, scale: 4 }),
    reorderLevel: numeric('reorder_level', { precision: 14, scale: 4 }).default('0').notNull(),
    reorderQuantity: numeric('reorder_quantity', { precision: 14, scale: 4 }).default('0').notNull(),

    standardPurchasePrice: numeric('standard_purchase_price', { precision: 14, scale: 2 }).default('0').notNull(),
    standardSellingPrice: numeric('standard_selling_price', { precision: 14, scale: 2 }).default('0').notNull(),
    costPrice: numeric('cost_price', { precision: 14, scale: 2 }).default('0').notNull(),
    /** Null = no floor/ceiling set — distinct from a floor of 0. */
    minimumSellingPrice: numeric('minimum_selling_price', { precision: 14, scale: 2 }),
    maximumSellingPrice: numeric('maximum_selling_price', { precision: 14, scale: 2 }),

    batchEnabled: boolean('batch_enabled').default(false).notNull(),
    serialEnabled: boolean('serial_enabled').default(false).notNull(),
    expiryEnabled: boolean('expiry_enabled').default(false).notNull(),
    /** Receipts must route to a QUARANTINE bin and wait for an explicit QC-pass putaway before becoming sellable/issuable stock. */
    qcRequired: boolean('qc_required').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),

    // Where this product is usable at all — independent of `productType`
    // (Purchase's own GOODS/SERVICE classification) and `crmProductTypeId`
    // (which CRM category). Default true on every row so shipping this never
    // removes a product from a picker it was already showing in.
    isCrmProduct: boolean('is_crm_product').default(true).notNull(),
    isPurchaseItem: boolean('is_purchase_item').default(true).notNull(),
    isInventoryItem: boolean('is_inventory_item').default(true).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('products_tenant_id_idx').on(table.tenantId),
    uniqueIndex('products_tenant_product_code_idx').on(table.tenantId, table.productCode),
    uniqueIndex('products_tenant_sku_idx').on(table.tenantId, table.sku),
    index('products_tenant_barcode_idx').on(table.tenantId, table.barcode),
    /** Lead/Opportunity search matches product requirement lines by their product's MPN. */
    index('products_tenant_mpn_idx').on(table.tenantId, table.mpnNumber),
    index('products_tenant_category_idx').on(table.tenantId, table.productCategoryId),
    index('products_tenant_name_idx').on(table.tenantId, table.productName),
    index('products_tenant_crm_product_type_idx').on(table.tenantId, table.crmProductTypeId),
  ],
);
