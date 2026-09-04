import { date, index, numeric, pgEnum, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { warehouses } from './org-structure.schema';
import { products } from './product-masters.schema';
import { tenants } from './tenants.schema';

export const stockTxnTypeEnum = pgEnum('stock_txn_type', [
  'OPENING_STOCK',
  'PURCHASE_RECEIPT',
  'PURCHASE_RETURN',
  'SALES_ISSUE',
  'SALES_RETURN',
  'STOCK_TRANSFER_IN',
  'STOCK_TRANSFER_OUT',
  'STOCK_ADJUSTMENT',
  'STOCK_CONSUMPTION',
  'STOCK_DAMAGE',
]);

/**
 * IMMUTABLE append-only ledger. Rows are never UPDATEd or DELETEd — a
 * correction is a new reversing row. Every column needed to audit a
 * movement is denormalised onto the row (opening/closing balance, unit
 * cost, reference document) so historical rows stay meaningful even if the
 * product or warehouse is later renamed.
 */
export const stockLedger = pgTable(
  'stock_ledger',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),

    txnType: stockTxnTypeEnum('txn_type').notNull(),
    txnDate: date('txn_date').notNull(),

    batchNumber: varchar('batch_number', { length: 50 }),
    serialNumber: varchar('serial_number', { length: 100 }),

    openingQuantity: numeric('opening_quantity', { precision: 14, scale: 4 }).notNull(),
    inQuantity: numeric('in_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    outQuantity: numeric('out_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    balanceQuantity: numeric('balance_quantity', { precision: 14, scale: 4 }).notNull(),

    /** Cost of this movement's units. */
    unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).default('0').notNull(),
    /** Weighted-average cost of the whole balance AFTER this movement. */
    balanceUnitCost: numeric('balance_unit_cost', { precision: 14, scale: 4 }).default('0').notNull(),
    stockValue: numeric('stock_value', { precision: 14, scale: 2 }).default('0').notNull(),

    referenceType: varchar('reference_type', { length: 40 }).notNull(),
    referenceId: uuid('reference_id'),
    referenceNumber: varchar('reference_number', { length: 30 }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('stock_ledger_tenant_id_idx').on(table.tenantId),
    // The primary read path: one product's movement history in a warehouse.
    index('stock_ledger_tenant_product_warehouse_idx').on(
      table.tenantId,
      table.productId,
      table.warehouseId,
      table.createdAt,
    ),
    index('stock_ledger_tenant_date_idx').on(table.tenantId, table.txnDate),
    index('stock_ledger_reference_idx').on(table.tenantId, table.referenceType, table.referenceId),
  ],
);

/**
 * Materialised running balance — a cache derived from stockLedger, held
 * separately so stock lookups don't aggregate the whole ledger.
 *
 * The UNIQUE (tenant_id, product_id, warehouse_id) index is load-bearing:
 * it is the row every stock mutation takes a `SELECT ... FOR UPDATE` lock
 * on, which is what makes concurrent GRN posting safe.
 */
export const stockBalances = pgTable(
  'stock_balances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),

    quantity: numeric('quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    /** Committed to outbound documents but not yet issued. Written by a later phase. */
    reservedQuantity: numeric('reserved_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    inTransitQuantity: numeric('in_transit_quantity', { precision: 14, scale: 4 }).default('0').notNull(),

    /** Running weighted-average cost. Recomputed on every receipt. */
    avgUnitCost: numeric('avg_unit_cost', { precision: 14, scale: 4 }).default('0').notNull(),
    stockValue: numeric('stock_value', { precision: 14, scale: 2 }).default('0').notNull(),

    lastMovementAt: timestamp('last_movement_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('stock_balances_tenant_product_warehouse_idx').on(table.tenantId, table.productId, table.warehouseId),
    index('stock_balances_tenant_id_idx').on(table.tenantId),
    index('stock_balances_tenant_warehouse_idx').on(table.tenantId, table.warehouseId),
  ],
);
