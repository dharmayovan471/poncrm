import { date, index, integer, numeric, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { saleOrderItems, saleOrders } from './sales.schema';
import { tenants } from './tenants.schema';

/**
 * Delivery plan of a sale order: one order line can be delivered in several
 * lots, each with its own date, quantity and delivery address.
 *
 * Purely a plan. Deliveries themselves are unchanged; how much of each lot is
 * done is worked out from the order line's dispatched quantity (earliest lot
 * first), so the plan never has to be kept in step with delivery posting.
 */
export const saleOrderDeliverySchedules = pgTable(
  'sale_order_delivery_schedules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    saleOrderId: uuid('sale_order_id')
      .notNull()
      .references(() => saleOrders.id, { onDelete: 'cascade' }),
    saleOrderItemId: uuid('sale_order_item_id')
      .notNull()
      .references(() => saleOrderItems.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').default(0).notNull(),
    scheduleDate: date('schedule_date').notNull(),
    quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
    deliveryAddress: text('delivery_address'),
    remarks: varchar('remarks', { length: 500 }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('so_delivery_schedules_order_idx').on(table.saleOrderId),
    index('so_delivery_schedules_tenant_date_idx').on(table.tenantId, table.scheduleDate),
    index('so_delivery_schedules_item_idx').on(table.saleOrderItemId),
  ],
);
