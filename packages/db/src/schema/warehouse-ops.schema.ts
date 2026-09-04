import { boolean, index, numeric, pgEnum, pgTable, primaryKey, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { warehouses } from './org-structure.schema';
import { products } from './product-masters.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';
import { bins } from './warehouse-locations.schema';

/**
 * Where stock physically sits inside a warehouse — an *operational* view
 * maintained only by putaway/pick task completion. Deliberately separate
 * from `stockBalances` (the financial source of truth): changing that
 * table's unique key to include a bin would ripple into every existing
 * GRN/PO/adjustment/transfer call site. This table can be under- or
 * over-counted relative to `stockBalances` without risk to the ledger.
 */
export const binStock = pgTable(
  'bin_stock',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    binId: uuid('bin_id')
      .notNull()
      .references(() => bins.id),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    quantity: numeric('quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('bin_stock_tenant_id_idx').on(table.tenantId),
    index('bin_stock_tenant_bin_idx').on(table.tenantId, table.binId),
    uniqueIndex('bin_stock_bin_product_idx').on(table.tenantId, table.binId, table.productId),
  ],
);

export const warehouseTaskStatusEnum = pgEnum('warehouse_task_status', ['PENDING', 'PARTIAL', 'COMPLETED']);

/**
 * A putaway task — created alongside the ledger movement (GRN receipt,
 * transfer receipt) it belongs to, never instead of it. Confirming a task
 * only updates `bin_stock`; the ledger/balance was already posted by
 * `applyStockMovement` in the same transaction that created this row.
 */
export const putawayTasks = pgTable(
  'putaway_tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),

    /** e.g. 'GRN' | 'STOCK_TRANSFER' — the document that produced this receipt. Not an FK: the source lives in a different table per type. */
    sourceDocType: varchar('source_doc_type', { length: 30 }).notNull(),
    sourceDocId: uuid('source_doc_id').notNull(),
    sourceDocNumber: varchar('source_doc_number', { length: 30 }).notNull(),

    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),

    suggestedBinId: uuid('suggested_bin_id').references(() => bins.id),
    actualBinId: uuid('actual_bin_id').references(() => bins.id),
    /** True when the product is flagged qcRequired — suggestedBinId then points at a QUARANTINE bin. */
    qcRequired: boolean('qc_required').default(false).notNull(),
    strategyUsed: varchar('strategy_used', { length: 30 }),
    overrideReason: varchar('override_reason', { length: 500 }),

    status: warehouseTaskStatusEnum('status').default('PENDING').notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    completedBy: uuid('completed_by').references(() => users.id),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('putaway_tasks_tenant_id_idx').on(table.tenantId),
    index('putaway_tasks_tenant_warehouse_idx').on(table.tenantId, table.warehouseId),
    index('putaway_tasks_tenant_status_idx').on(table.tenantId, table.status),
    index('putaway_tasks_source_idx').on(table.tenantId, table.sourceDocType, table.sourceDocId),
  ],
);

/**
 * A pick task — the mirror of putawayTasks for outbound stock. Only Stock
 * Transfer dispatch calls this today (no Sale Order/Production module
 * exists yet); `createPickTask` is the stable contract those modules will
 * call once built, per the spec's integration-contract requirement.
 */
export const pickTasks = pgTable(
  'pick_tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),

    sourceDocType: varchar('source_doc_type', { length: 30 }).notNull(),
    sourceDocId: uuid('source_doc_id').notNull(),
    sourceDocNumber: varchar('source_doc_number', { length: 30 }).notNull(),

    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    requestedQuantity: numeric('requested_quantity', { precision: 14, scale: 4 }).notNull(),
    pickedQuantity: numeric('picked_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    /** True once picked < requested and the task was still completed — the shortfall is visible to whoever's waiting on fulfilment. */
    shortPicked: boolean('short_picked').default(false).notNull(),

    suggestedBinId: uuid('suggested_bin_id').references(() => bins.id),
    actualBinId: uuid('actual_bin_id').references(() => bins.id),
    /** The batch FEFO selected, if the product is batch-tracked. */
    batchNumber: varchar('batch_number', { length: 50 }),
    strategyUsed: varchar('strategy_used', { length: 30 }),

    status: warehouseTaskStatusEnum('status').default('PENDING').notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    completedBy: uuid('completed_by').references(() => users.id),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('pick_tasks_tenant_id_idx').on(table.tenantId),
    index('pick_tasks_tenant_warehouse_idx').on(table.tenantId, table.warehouseId),
    index('pick_tasks_tenant_status_idx').on(table.tenantId, table.status),
    index('pick_tasks_source_idx').on(table.tenantId, table.sourceDocType, table.sourceDocId),
  ],
);

/**
 * Per-user warehouse access, checked only when the user's
 * `users.warehouseAccessMode` is 'SPECIFIC'. Absent entirely for an 'ALL'
 * user — there's nothing to enumerate.
 */
export const warehouseUserScope = pgTable(
  'warehouse_user_scope',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.warehouseId] }),
    index('warehouse_user_scope_tenant_idx').on(table.tenantId),
    index('warehouse_user_scope_warehouse_idx').on(table.tenantId, table.warehouseId),
  ],
);
