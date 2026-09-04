import { date, index, integer, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { masterColumns, masterIndexes } from './crm-masters.schema';
import { warehouses } from './org-structure.schema';
import { products } from './product-masters.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';
import { bins } from './warehouse-locations.schema';

export const adjustmentStatusEnum = pgEnum('adjustment_status', ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'POSTED', 'REJECTED', 'CANCELLED']);
export const adjustmentTypeEnum = pgEnum('adjustment_type', ['INCREASE', 'DECREASE']);

/** Setup-Master lookups, alongside the existing adjustmentReasonEnum below — additive, the UI may migrate to this master later without changing today's fixed-enum behaviour. */
export const stockAdjustmentReasons = pgTable('stock_adjustment_reasons', masterColumns(), (t) => masterIndexes(t, 'stock_adjustment_reasons'));
export const openingStockTypes = pgTable('opening_stock_types', masterColumns(), (t) => masterIndexes(t, 'opening_stock_types'));

export const adjustmentReasonEnum = pgEnum('adjustment_reason', [
  'PHYSICAL_COUNT',
  'DAMAGE',
  'EXPIRED',
  'LOST',
  'FOUND',
  'CORRECTION',
  'OTHER',
]);

export const transferStatusEnum = pgEnum('transfer_status', [
  'DRAFT',
  'APPROVED',
  'DISPATCHED',
  'PARTIALLY_RECEIVED',
  'COMPLETED',
  'CANCELLED',
]);

/* ------------------------------------------------------------------ */
/* Stock Adjustment (spec §17)                                         */
/* ------------------------------------------------------------------ */

/**
 * Corrects a stock balance against a counted or observed reality. Posting is
 * gated behind approval — an adjustment is the one place a user can create or
 * destroy inventory without a supplier document, so it never posts straight
 * from draft.
 */
export const stockAdjustments = pgTable(
  'stock_adjustments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    adjustmentNumber: varchar('adjustment_number', { length: 30 }).notNull(),
    adjustmentDate: date('adjustment_date').notNull(),

    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    adjustmentType: adjustmentTypeEnum('adjustment_type').notNull(),
    reason: adjustmentReasonEnum('reason').notNull(),
    remarks: text('remarks'),

    status: adjustmentStatusEnum('status').default('DRAFT').notNull(),
    approvedById: uuid('approved_by_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvalComments: text('approval_comments'),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by').references(() => users.id),

    totalQuantity: numeric('total_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    /** Valued at the balance's average cost when posted. */
    totalValue: numeric('total_value', { precision: 14, scale: 2 }).default('0').notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('stock_adjustments_tenant_id_idx').on(table.tenantId),
    uniqueIndex('stock_adjustments_tenant_number_idx').on(table.tenantId, table.adjustmentNumber),
    index('stock_adjustments_tenant_status_idx').on(table.tenantId, table.status),
    index('stock_adjustments_tenant_date_idx').on(table.tenantId, table.adjustmentDate),
    index('stock_adjustments_tenant_warehouse_idx').on(table.tenantId, table.warehouseId),
  ],
);

export const stockAdjustmentItems = pgTable(
  'stock_adjustment_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    stockAdjustmentId: uuid('stock_adjustment_id')
      .notNull()
      .references(() => stockAdjustments.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),

    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    /** Snapshot of the balance when the line was drafted, for the variance view. */
    systemQuantity: numeric('system_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    /** What was actually counted or observed. */
    physicalQuantity: numeric('physical_quantity', { precision: 14, scale: 4 }),
    /** The signed movement to apply — always positive; direction comes from the header type. */
    adjustmentQuantity: numeric('adjustment_quantity', { precision: 14, scale: 4 }).notNull(),
    unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).default('0').notNull(),
    lineValue: numeric('line_value', { precision: 14, scale: 2 }).default('0').notNull(),
    batchNumber: varchar('batch_number', { length: 50 }),
    remarks: varchar('remarks', { length: 500 }),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('stock_adjustment_items_tenant_id_idx').on(table.tenantId),
    index('stock_adjustment_items_adjustment_idx').on(table.stockAdjustmentId),
    index('stock_adjustment_items_product_idx').on(table.tenantId, table.productId),
  ],
);

/* ------------------------------------------------------------------ */
/* Stock Transfer (spec §18)                                           */
/* ------------------------------------------------------------------ */

/**
 * Moves stock between warehouses in two steps. Dispatch takes stock OUT of
 * the source and parks it in transit; only receipt brings it IN at the
 * destination. The spec is explicit that destination stock must not rise
 * until the receiving process completes, so goods in transit are visible but
 * belong to neither warehouse's on-hand balance.
 */
export const stockTransfers = pgTable(
  'stock_transfers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    transferNumber: varchar('transfer_number', { length: 30 }).notNull(),
    transferDate: date('transfer_date').notNull(),

    sourceWarehouseId: uuid('source_warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    destinationWarehouseId: uuid('destination_warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    remarks: text('remarks'),

    status: transferStatusEnum('status').default('DRAFT').notNull(),
    approvedById: uuid('approved_by_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
    dispatchedBy: uuid('dispatched_by').references(() => users.id),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: varchar('cancel_reason', { length: 500 }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('stock_transfers_tenant_id_idx').on(table.tenantId),
    uniqueIndex('stock_transfers_tenant_number_idx').on(table.tenantId, table.transferNumber),
    index('stock_transfers_tenant_status_idx').on(table.tenantId, table.status),
    index('stock_transfers_tenant_source_idx').on(table.tenantId, table.sourceWarehouseId),
    index('stock_transfers_tenant_destination_idx').on(table.tenantId, table.destinationWarehouseId),
    index('stock_transfers_tenant_date_idx').on(table.tenantId, table.transferDate),
  ],
);

export const stockTransferItems = pgTable(
  'stock_transfer_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    stockTransferId: uuid('stock_transfer_id')
      .notNull()
      .references(() => stockTransfers.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),

    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
    /** Advanced on dispatch; what actually left the source. */
    dispatchedQuantity: numeric('dispatched_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    /** Advanced on receipt; what actually arrived. May trail dispatched (shortage in transit). */
    receivedQuantity: numeric('received_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    /** Set only when the source/destination warehouse has bin tracking enabled — an intra-warehouse or bin-aware inter-warehouse move. */
    sourceBinId: uuid('source_bin_id').references(() => bins.id),
    destinationBinId: uuid('destination_bin_id').references(() => bins.id),
    /** Cost carried across so the destination values the stock the same way. */
    unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).default('0').notNull(),
    batchNumber: varchar('batch_number', { length: 50 }),
    remarks: varchar('remarks', { length: 500 }),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('stock_transfer_items_tenant_id_idx').on(table.tenantId),
    index('stock_transfer_items_transfer_idx').on(table.stockTransferId),
    index('stock_transfer_items_product_idx').on(table.tenantId, table.productId),
  ],
);

/* ------------------------------------------------------------------ */
/* Opening Stock (spec §19)                                            */
/* ------------------------------------------------------------------ */

/**
 * Seeds balances when a warehouse or financial year starts. Posting writes an
 * OPENING_STOCK ledger row like any other movement — the spec is explicit
 * that opening stock must not be inserted straight into the balance without
 * transaction history.
 */
export const openingStocks = pgTable(
  'opening_stocks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    openingNumber: varchar('opening_number', { length: 30 }).notNull(),
    openingDate: date('opening_date').notNull(),
    financialYear: varchar('financial_year', { length: 20 }),

    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    remarks: text('remarks'),

    status: adjustmentStatusEnum('status').default('DRAFT').notNull(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by').references(() => users.id),

    totalQuantity: numeric('total_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    totalValue: numeric('total_value', { precision: 14, scale: 2 }).default('0').notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('opening_stocks_tenant_id_idx').on(table.tenantId),
    uniqueIndex('opening_stocks_tenant_number_idx').on(table.tenantId, table.openingNumber),
    index('opening_stocks_tenant_warehouse_idx').on(table.tenantId, table.warehouseId),
  ],
);

export const openingStockItems = pgTable(
  'opening_stock_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    openingStockId: uuid('opening_stock_id')
      .notNull()
      .references(() => openingStocks.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),

    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
    unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).notNull(),
    totalValue: numeric('total_value', { precision: 14, scale: 2 }).default('0').notNull(),
    batchNumber: varchar('batch_number', { length: 50 }),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('opening_stock_items_tenant_id_idx').on(table.tenantId),
    index('opening_stock_items_opening_idx').on(table.openingStockId),
    index('opening_stock_items_product_idx').on(table.tenantId, table.productId),
  ],
);
