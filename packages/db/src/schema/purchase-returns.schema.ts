import { date, index, integer, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { goodsReceiptNotes, grnItems } from './grn.schema';
import { warehouses } from './org-structure.schema';
import { products } from './product-masters.schema';
import { suppliers } from './purchase-masters.schema';
import { purchaseOrders } from './purchase-orders.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

export const purchaseReturnStatusEnum = pgEnum('purchase_return_status', ['DRAFT', 'POSTED', 'CANCELLED']);

export const returnReasonEnum = pgEnum('return_reason', [
  'DAMAGED',
  'DEFECTIVE',
  'WRONG_ITEM',
  'EXCESS_QUANTITY',
  'QUALITY_ISSUE',
  'EXPIRED',
  'OTHER',
]);

/**
 * Goods sent back to a supplier. Posting one moves stock OUT — the mirror of
 * a GRN — writing its own immutable ledger rows rather than editing the
 * original receipt.
 */
export const purchaseReturns = pgTable(
  'purchase_returns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    returnNumber: varchar('return_number', { length: 30 }).notNull(),
    returnDate: date('return_date').notNull(),

    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id),
    /** The receipt being returned against — bounds how much may be sent back. */
    grnId: uuid('grn_id')
      .notNull()
      .references(() => goodsReceiptNotes.id),
    purchaseOrderId: uuid('purchase_order_id')
      .notNull()
      .references(() => purchaseOrders.id),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),

    reason: returnReasonEnum('reason').notNull(),
    remarks: text('remarks'),

    status: purchaseReturnStatusEnum('status').default('DRAFT').notNull(),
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
    index('purchase_returns_tenant_id_idx').on(table.tenantId),
    uniqueIndex('purchase_returns_tenant_return_number_idx').on(table.tenantId, table.returnNumber),
    index('purchase_returns_tenant_grn_idx').on(table.tenantId, table.grnId),
    index('purchase_returns_tenant_supplier_idx').on(table.tenantId, table.supplierId),
    index('purchase_returns_tenant_status_idx').on(table.tenantId, table.status),
    index('purchase_returns_tenant_date_idx').on(table.tenantId, table.returnDate),
  ],
);

export const purchaseReturnItems = pgTable(
  'purchase_return_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    purchaseReturnId: uuid('purchase_return_id')
      .notNull()
      .references(() => purchaseReturns.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),

    /** The receipt line this return draws from — the cap on returnable quantity. */
    grnItemId: uuid('grn_item_id')
      .notNull()
      .references(() => grnItems.id),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),

    quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
    unitRate: numeric('unit_rate', { precision: 14, scale: 2 }).notNull(),
    lineValue: numeric('line_value', { precision: 14, scale: 2 }).default('0').notNull(),

    batchNumber: varchar('batch_number', { length: 50 }),
    reason: returnReasonEnum('reason'),
    remarks: varchar('remarks', { length: 500 }),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('purchase_return_items_tenant_id_idx').on(table.tenantId),
    index('purchase_return_items_return_idx').on(table.purchaseReturnId),
    index('purchase_return_items_grn_item_idx').on(table.grnItemId),
    index('purchase_return_items_product_idx').on(table.tenantId, table.productId),
  ],
);
