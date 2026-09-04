import { date, index, numeric, pgEnum, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { goodsReceiptNotes } from './grn.schema';
import { warehouses } from './org-structure.schema';
import { products } from './product-masters.schema';
import { suppliers } from './purchase-masters.schema';
import { tenants } from './tenants.schema';

export const serialStatusEnum = pgEnum('serial_status', [
  'AVAILABLE',
  'RESERVED',
  'ISSUED',
  'RETURNED',
  'DAMAGED',
  'SCRAPPED',
]);

/**
 * A batch/lot of a product, created when goods are received against a
 * batch-tracked product. Identified by (tenant, product, batchNumber) — the
 * same batch number from two different suppliers for the same product is the
 * same batch, which is how a lot recall works.
 *
 * `availableQuantity` is a materialised balance like stock_balances: it is
 * decremented as the batch is consumed, so "what is left of lot X" is
 * answerable without walking the ledger.
 */
export const batches = pgTable(
  'batches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    batchNumber: varchar('batch_number', { length: 50 }).notNull(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),

    manufacturingDate: date('manufacturing_date'),
    expiryDate: date('expiry_date'),

    /** Provenance — where this lot first entered stock. */
    supplierId: uuid('supplier_id').references(() => suppliers.id),
    grnId: uuid('grn_id').references(() => goodsReceiptNotes.id),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id),

    receivedQuantity: numeric('received_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    availableQuantity: numeric('available_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).default('0').notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('batches_tenant_id_idx').on(table.tenantId),
    // One row per lot of a product. Receiving the same lot again tops up the
    // existing row rather than creating a duplicate.
    uniqueIndex('batches_tenant_product_batch_idx').on(table.tenantId, table.productId, table.batchNumber),
    index('batches_tenant_expiry_idx').on(table.tenantId, table.expiryDate),
    index('batches_tenant_product_idx').on(table.tenantId, table.productId),
  ],
);

/**
 * One row per physical unit of a serialised product.
 *
 * The unique index on (tenant, serialNumber) is the mechanism behind the
 * spec's rule that a serial must never be available in two warehouses at
 * once: there is only ever one row per serial, carrying one warehouse and one
 * status, so the situation is unrepresentable rather than merely guarded
 * against.
 */
export const serialNumbers = pgTable(
  'serial_numbers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    serialNumber: varchar('serial_number', { length: 100 }).notNull(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    batchId: uuid('batch_id').references(() => batches.id),

    supplierId: uuid('supplier_id').references(() => suppliers.id),
    grnId: uuid('grn_id').references(() => goodsReceiptNotes.id),
    /** Where the unit currently is. Null once it has left the business. */
    warehouseId: uuid('warehouse_id').references(() => warehouses.id),

    status: serialStatusEnum('status').default('AVAILABLE').notNull(),
    purchaseDate: date('purchase_date'),
    unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).default('0').notNull(),
    remarks: varchar('remarks', { length: 500 }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('serial_numbers_tenant_id_idx').on(table.tenantId),
    // The invariant: a serial number exists exactly once per tenant.
    uniqueIndex('serial_numbers_tenant_serial_idx').on(table.tenantId, table.serialNumber),
    index('serial_numbers_tenant_product_idx').on(table.tenantId, table.productId),
    index('serial_numbers_tenant_status_idx').on(table.tenantId, table.status),
    index('serial_numbers_tenant_warehouse_idx').on(table.tenantId, table.warehouseId),
    index('serial_numbers_batch_idx').on(table.batchId),
  ],
);
