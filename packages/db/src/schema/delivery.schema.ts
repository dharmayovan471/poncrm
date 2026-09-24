import { date, index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { deliveryTypes, drivers, transporters, vehicles } from './logistics.schema';
import { warehouses } from './org-structure.schema';
import { products } from './product-masters.schema';
import { saleOrderItems, saleOrders } from './sales.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

export const deliveryStatusEnum = pgEnum('delivery_status', ['DRAFT', 'POSTED', 'CANCELLED']);

/**
 * One shipment event against a Sale Order — the structural mirror of
 * goods_receipt_notes, reversed direction (shipping vs receiving). A Sale
 * Order can have many Deliveries (partial fulfillment); each Delivery has
 * its own document number, transport capture and immutable line history,
 * which the previous bare "dispatch" action never persisted.
 */
export const deliveries = pgTable(
  'deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    deliveryNumber: varchar('delivery_number', { length: 30 }).notNull(),
    deliveryDate: date('delivery_date').notNull(),
    /** Setup-Master classification only — optional, not read by any existing status flow. */
    deliveryTypeId: uuid('delivery_type_id').references(() => deliveryTypes.id),

    saleOrderId: uuid('sale_order_id')
      .notNull()
      .references(() => saleOrders.id),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    dispatchedById: uuid('dispatched_by_id').references(() => users.id),

    transporterId: uuid('transporter_id').references(() => transporters.id),
    vehicleId: uuid('vehicle_id').references(() => vehicles.id),
    driverId: uuid('driver_id').references(() => drivers.id),
    trackingNumber: varchar('tracking_number', { length: 50 }),
    /** The transporter's own consignment/docket reference, distinct from our tracking number. */
    docketNumber: varchar('docket_number', { length: 50 }),
    /** Statutory e-way bill for the consignment. */
    ewayBillNumber: varchar('eway_bill_number', { length: 30 }),
    /**
     * Quality-control sign-off for this dispatch. Recorded here rather than on
     * the sale order because QC happens per consignment — a part-shipped order
     * has one report per dispatch, which a single field on the order could not
     * hold. The order's printed sheet reads them back through its deliveries.
     */
    qcReportDate: date('qc_report_date'),
    qcVerifiedBy: varchar('qc_verified_by', { length: 150 }),
    /** Snapshot at delivery time — independent of the sale order's own shipping address, which may change later. */
    shippingAddress: text('shipping_address'),
    /** The customer-side signee — free text, not a system user. */
    receivedByName: varchar('received_by_name', { length: 150 }),
    remarks: text('remarks'),

    status: deliveryStatusEnum('status').default('DRAFT').notNull(),
    /** Set when the delivery is posted; a posted delivery is immutable from then on. */
    postedAt: timestamp('posted_at', { withTimezone: true }),
    postedBy: uuid('posted_by').references(() => users.id),

    totalDeliveredQuantity: numeric('total_delivered_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    totalValue: numeric('total_value', { precision: 14, scale: 2 }).default('0').notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('deliveries_tenant_id_idx').on(table.tenantId),
    uniqueIndex('deliveries_tenant_number_idx').on(table.tenantId, table.deliveryNumber),
    index('deliveries_tenant_so_idx').on(table.tenantId, table.saleOrderId),
    index('deliveries_tenant_status_idx').on(table.tenantId, table.status),
    index('deliveries_tenant_date_idx').on(table.tenantId, table.deliveryDate),
  ],
);

export const deliveryItems = pgTable(
  'delivery_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    deliveryId: uuid('delivery_id')
      .notNull()
      .references(() => deliveries.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),

    saleOrderItemId: uuid('sale_order_item_id')
      .notNull()
      .references(() => saleOrderItems.id),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),

    deliveredQuantity: numeric('delivered_quantity', { precision: 14, scale: 4 }).notNull(),
    unitRate: numeric('unit_rate', { precision: 14, scale: 2 }).notNull(),
    lineValue: numeric('line_value', { precision: 14, scale: 2 }).default('0').notNull(),
    /** Advanced by a future Sales Return; caps how much of this line can still be sent back. Unused until that document exists — mirrors grn_items' own forward-compatible returnedQuantity. */
    returnedQuantity: numeric('returned_quantity', { precision: 14, scale: 4 }).default('0').notNull(),

    batchNumber: varchar('batch_number', { length: 50 }),
    serialNumbers: jsonb('serial_numbers').$type<string[]>(),
    remarks: varchar('remarks', { length: 500 }),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('delivery_items_tenant_id_idx').on(table.tenantId),
    index('delivery_items_delivery_idx').on(table.deliveryId),
    index('delivery_items_so_item_idx').on(table.saleOrderItemId),
    index('delivery_items_product_idx').on(table.tenantId, table.productId),
  ],
);
