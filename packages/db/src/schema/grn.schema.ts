import { date, index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { warehouses } from './org-structure.schema';
import { products } from './product-masters.schema';
import { grnTypes, suppliers } from './purchase-masters.schema';
import { purchaseOrderItems, purchaseOrders } from './purchase-orders.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

export const grnStatusEnum = pgEnum('grn_status', ['DRAFT', 'POSTED', 'CANCELLED']);

export const goodsReceiptNotes = pgTable(
  'goods_receipt_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    grnNumber: varchar('grn_number', { length: 30 }).notNull(),
    grnDate: date('grn_date').notNull(),
    /** Setup-Master classification only — optional, not read by any existing status flow. */
    grnTypeId: uuid('grn_type_id').references(() => grnTypes.id),

    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id),
    purchaseOrderId: uuid('purchase_order_id')
      .notNull()
      .references(() => purchaseOrders.id),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    receivedById: uuid('received_by_id').references(() => users.id),

    vehicleNumber: varchar('vehicle_number', { length: 30 }),
    deliveryNoteNumber: varchar('delivery_note_number', { length: 50 }),
    supplierInvoiceNumber: varchar('supplier_invoice_number', { length: 50 }),
    remarks: text('remarks'),

    status: grnStatusEnum('status').default('DRAFT').notNull(),
    /** Set when the GRN is posted; a posted GRN is immutable from then on. */
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by').references(() => users.id),

    totalReceivedQuantity: numeric('total_received_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    totalAcceptedQuantity: numeric('total_accepted_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    totalValue: numeric('total_value', { precision: 14, scale: 2 }).default('0').notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('goods_receipt_notes_tenant_id_idx').on(table.tenantId),
    uniqueIndex('goods_receipt_notes_tenant_grn_number_idx').on(table.tenantId, table.grnNumber),
    index('goods_receipt_notes_tenant_po_idx').on(table.tenantId, table.purchaseOrderId),
    index('goods_receipt_notes_tenant_status_idx').on(table.tenantId, table.status),
    index('goods_receipt_notes_tenant_date_idx').on(table.tenantId, table.grnDate),
  ],
);

export const grnItems = pgTable(
  'grn_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    grnId: uuid('grn_id')
      .notNull()
      .references(() => goodsReceiptNotes.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),

    purchaseOrderItemId: uuid('purchase_order_item_id')
      .notNull()
      .references(() => purchaseOrderItems.id),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),

    receivedQuantity: numeric('received_quantity', { precision: 14, scale: 4 }).notNull(),
    acceptedQuantity: numeric('accepted_quantity', { precision: 14, scale: 4 }).notNull(),
    rejectedQuantity: numeric('rejected_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    damagedQuantity: numeric('damaged_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    unitRate: numeric('unit_rate', { precision: 14, scale: 2 }).notNull(),
    lineValue: numeric('line_value', { precision: 14, scale: 2 }).default('0').notNull(),
    /** Advanced by purchase returns; caps how much of this line can still be sent back. */
    returnedQuantity: numeric('returned_quantity', { precision: 14, scale: 4 }).default('0').notNull(),

    // Captured now so posted history never needs reshaping when the
    // batch/serial/expiry phase lands. Not enforced against the product's
    // batchEnabled/serialEnabled flags yet.
    batchNumber: varchar('batch_number', { length: 50 }),
    serialNumbers: jsonb('serial_numbers').$type<string[]>(),
    manufacturingDate: date('manufacturing_date'),
    expiryDate: date('expiry_date'),
    remarks: varchar('remarks', { length: 500 }),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('grn_items_tenant_id_idx').on(table.tenantId),
    index('grn_items_grn_idx').on(table.grnId),
    index('grn_items_po_item_idx').on(table.purchaseOrderItemId),
    index('grn_items_product_idx').on(table.tenantId, table.productId),
  ],
);
