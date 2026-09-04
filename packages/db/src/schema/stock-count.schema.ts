import { boolean, date, index, integer, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { warehouses } from './org-structure.schema';
import { products } from './product-masters.schema';
import { stockAdjustments } from './stock-operations.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';
import { bins, zones } from './warehouse-locations.schema';

export const countStatusEnum = pgEnum('count_status', [
  'DRAFT',
  'IN_PROGRESS',
  'PENDING_APPROVAL',
  'APPROVED',
  'COMPLETED',
  'CANCELLED',
]);

/**
 * A physical stock count (spec §20).
 *
 * The system quantity is snapshotted onto each line when the count is
 * started, NOT read live at approval time. If it were read live, stock moving
 * during the count would silently change the variance the counter is being
 * asked to explain, and the adjustment would post against a number nobody
 * ever saw. `frozenAt` records when that snapshot was taken.
 */
export const stockCounts = pgTable(
  'stock_counts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    countNumber: varchar('count_number', { length: 30 }).notNull(),
    countDate: date('count_date').notNull(),

    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    /** Narrows the count's scope within the warehouse — both optional, null means "the whole warehouse". */
    zoneId: uuid('zone_id').references(() => zones.id),
    binId: uuid('bin_id').references(() => bins.id),
    countedById: uuid('counted_by_id').references(() => users.id),
    remarks: text('remarks'),

    /** When true (the default), the counter-facing API withholds systemQuantity until the line is submitted, to avoid biasing the count. */
    blindCount: boolean('blind_count').default(true).notNull(),
    status: countStatusEnum('status').default('DRAFT').notNull(),
    /** When the system quantities were captured — the variance is relative to this moment. */
    frozenAt: timestamp('frozen_at', { withTimezone: true }),
    approvedById: uuid('approved_by_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvalComments: text('approval_comments'),
    completedAt: timestamp('completed_at', { withTimezone: true }),

    /** The adjustment generated from this count's variances, once approved. */
    adjustmentId: uuid('adjustment_id').references(() => stockAdjustments.id),

    totalLines: integer('total_lines').default(0).notNull(),
    countedLines: integer('counted_lines').default(0).notNull(),
    varianceLines: integer('variance_lines').default(0).notNull(),
    varianceValue: numeric('variance_value', { precision: 14, scale: 2 }).default('0').notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('stock_counts_tenant_id_idx').on(table.tenantId),
    uniqueIndex('stock_counts_tenant_number_idx').on(table.tenantId, table.countNumber),
    index('stock_counts_tenant_status_idx').on(table.tenantId, table.status),
    index('stock_counts_tenant_warehouse_idx').on(table.tenantId, table.warehouseId),
    index('stock_counts_tenant_date_idx').on(table.tenantId, table.countDate),
  ],
);

export const stockCountItems = pgTable(
  'stock_count_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    stockCountId: uuid('stock_count_id')
      .notNull()
      .references(() => stockCounts.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),

    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    /** Snapshot taken when the count was frozen. Never refreshed. */
    systemQuantity: numeric('system_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    /** Null until somebody actually counts this line — distinct from a counted zero. */
    countedQuantity: numeric('counted_quantity', { precision: 14, scale: 4 }),
    /** counted − system. Positive means more on the shelf than the system thought. */
    varianceQuantity: numeric('variance_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).default('0').notNull(),
    varianceValue: numeric('variance_value', { precision: 14, scale: 2 }).default('0').notNull(),
    batchNumber: varchar('batch_number', { length: 50 }),
    remarks: varchar('remarks', { length: 500 }),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('stock_count_items_tenant_id_idx').on(table.tenantId),
    index('stock_count_items_count_idx').on(table.stockCountId),
    index('stock_count_items_product_idx').on(table.tenantId, table.productId),
  ],
);
