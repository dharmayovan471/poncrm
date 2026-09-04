import { boolean, date, index, integer, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { masterColumns, masterIndexes, territories, salesTeams } from './crm-masters.schema';
import { contacts, customerDivisions, customers } from './crm-customers.schema';
import { currencies, paymentTermsMaster } from './currency.schema';
import { opportunities } from './opportunities.schema';
import { warehouses } from './org-structure.schema';
import { products, taxGroups, uoms } from './product-masters.schema';
import { approvalDecisionEnum } from './purchase-orders.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/** Setup-Master lookups — classification only, not wired into quotation/order status flow or totals. */
export const quotationTypes = pgTable('quotation_types', masterColumns(), (t) => masterIndexes(t, 'quotation_types'));
export const saleOrderTypes = pgTable('sale_order_types', masterColumns(), (t) => masterIndexes(t, 'sale_order_types'));
export const discountTypes = pgTable('discount_types', masterColumns(), (t) => masterIndexes(t, 'discount_types'));
export const taxCategories = pgTable('tax_categories', masterColumns(), (t) => masterIndexes(t, 'tax_categories'));

export const salesQuotationStatusEnum = pgEnum('sales_quotation_status', [
  'DRAFT',
  'SENT',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'CONVERTED',
]);

export const saleOrderStatusEnum = pgEnum('sale_order_status', [
  'DRAFT',
  'PENDING_APPROVAL',
  'CONFIRMED',
  'PARTIALLY_FULFILLED',
  'FULFILLED',
  'CANCELLED',
]);

/**
 * A Sales Quotation. Money columns follow the same "server derives, client
 * inputs only" discipline as purchase_orders — see recalculateQuotationTotals
 * in quotation.service.ts.
 */
export const quotations = pgTable(
  'quotations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    quotationNumber: varchar('quotation_number', { length: 30 }).notNull(),
    quotationDate: date('quotation_date').notNull(),
    validUntil: date('valid_until'),
    /** Setup-Master classification only — optional, not read by any existing calculation or status flow. */
    quotationTypeId: uuid('quotation_type_id').references(() => quotationTypes.id),

    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    divisionId: uuid('division_id').references(() => customerDivisions.id),
    contactId: uuid('contact_id').references(() => contacts.id),
    /** Where this quotation came from, if anywhere — not required, a quotation can be raised cold. */
    opportunityId: uuid('opportunity_id').references(() => opportunities.id),

    salesTeamId: uuid('sales_team_id').references(() => salesTeams.id),
    territoryId: uuid('territory_id').references(() => territories.id),
    currencyId: uuid('currency_id').references(() => currencies.id),
    paymentTermId: uuid('payment_term_id').references(() => paymentTermsMaster.id),

    // Every one of these is derived server-side by recalculateQuotationTotals().
    subtotal: numeric('subtotal', { precision: 14, scale: 2 }).default('0').notNull(),
    orderDiscountPercent: numeric('order_discount_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    orderDiscountAmount: numeric('order_discount_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    shippingCharge: numeric('shipping_charge', { precision: 14, scale: 2 }).default('0').notNull(),
    otherCharges: numeric('other_charges', { precision: 14, scale: 2 }).default('0').notNull(),
    roundOff: numeric('round_off', { precision: 14, scale: 2 }).default('0').notNull(),
    grandTotal: numeric('grand_total', { precision: 14, scale: 2 }).default('0').notNull(),

    status: salesQuotationStatusEnum('status').default('DRAFT').notNull(),
    /** Plain uuid, not an FK — matches this codebase's existing provenance-link convention (see purchase_orders.source_quotation_id) rather than risking a circular schema reference. */
    convertedToSaleOrderId: uuid('converted_to_sale_order_id'),
    remarks: text('remarks'),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('quotations_tenant_id_idx').on(table.tenantId),
    uniqueIndex('quotations_tenant_number_idx').on(table.tenantId, table.quotationNumber),
    index('quotations_tenant_status_idx').on(table.tenantId, table.status),
    index('quotations_tenant_customer_idx').on(table.tenantId, table.customerId),
    index('quotations_tenant_date_idx').on(table.tenantId, table.quotationDate),
  ],
);

export const quotationItems = pgTable(
  'quotation_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotations.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),

    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    description: varchar('description', { length: 500 }),
    quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
    uomId: uuid('uom_id').references(() => uoms.id),
    unitRate: numeric('unit_rate', { precision: 14, scale: 2 }).notNull(),
    discountPercent: numeric('discount_percent', { precision: 5, scale: 2 }).default('0').notNull(),

    // Derived server-side.
    discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    taxGroupId: uuid('tax_group_id').references(() => taxGroups.id),
    taxPercent: numeric('tax_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    lineTotal: numeric('line_total', { precision: 14, scale: 2 }).default('0').notNull(),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('quotation_items_tenant_id_idx').on(table.tenantId),
    index('quotation_items_quotation_idx').on(table.quotationId),
    index('quotation_items_product_idx').on(table.tenantId, table.productId),
  ],
);

/**
 * A Sale Order. Stock is never mutated directly from this table — every
 * quantity change flows through inventory.service.ts's applyStockMovement/
 * reserveStock/releaseReservedStock, called from sale-order.service.ts.
 */
export const saleOrders = pgTable(
  'sale_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    orderNumber: varchar('order_number', { length: 30 }).notNull(),
    orderDate: date('order_date').notNull(),
    expectedDeliveryDate: date('expected_delivery_date'),
    /** Setup-Master classification only — optional, not read by any existing calculation or status flow. */
    orderTypeId: uuid('order_type_id').references(() => saleOrderTypes.id),

    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    divisionId: uuid('division_id').references(() => customerDivisions.id),
    contactId: uuid('contact_id').references(() => contacts.id),
    /** Plain uuids, matching purchase_orders' provenance-link convention — never enforced as FKs. */
    sourceQuotationId: uuid('source_quotation_id'),
    sourceOpportunityId: uuid('source_opportunity_id'),

    salesTeamId: uuid('sales_team_id').references(() => salesTeams.id),
    territoryId: uuid('territory_id').references(() => territories.id),
    currencyId: uuid('currency_id').references(() => currencies.id),
    paymentTermId: uuid('payment_term_id').references(() => paymentTermsMaster.id),
    /** Default fulfillment warehouse — a line may override it (sale_order_items.warehouse_id). */
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),

    billingAddress: text('billing_address'),
    shippingAddress: text('shipping_address'),

    // Every one of these is derived server-side by recalculateSaleOrderTotals().
    subtotal: numeric('subtotal', { precision: 14, scale: 2 }).default('0').notNull(),
    orderDiscountPercent: numeric('order_discount_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    orderDiscountAmount: numeric('order_discount_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    shippingCharge: numeric('shipping_charge', { precision: 14, scale: 2 }).default('0').notNull(),
    otherCharges: numeric('other_charges', { precision: 14, scale: 2 }).default('0').notNull(),
    roundOff: numeric('round_off', { precision: 14, scale: 2 }).default('0').notNull(),
    grandTotal: numeric('grand_total', { precision: 14, scale: 2 }).default('0').notNull(),

    status: saleOrderStatusEnum('status').default('DRAFT').notNull(),
    /** How many approval levels this order's value requires, resolved at submit time — mirrors purchase_orders. */
    requiredApprovalLevels: integer('required_approval_levels').default(1).notNull(),
    currentApprovalLevel: integer('current_approval_level').default(0).notNull(),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    /** When stock was reserved — distinct from approvedAt since a low-value order confirms without any approval step. */
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: varchar('cancel_reason', { length: 500 }),
    /** Header-level: a line short of available stock is flagged rather than blocking confirmation when true. */
    allowBackorder: boolean('allow_backorder').default(false).notNull(),
    remarks: text('remarks'),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('sale_orders_tenant_id_idx').on(table.tenantId),
    uniqueIndex('sale_orders_tenant_number_idx').on(table.tenantId, table.orderNumber),
    index('sale_orders_tenant_status_idx').on(table.tenantId, table.status),
    index('sale_orders_tenant_customer_idx').on(table.tenantId, table.customerId),
    index('sale_orders_tenant_date_idx').on(table.tenantId, table.orderDate),
    index('sale_orders_tenant_delivery_date_idx').on(table.tenantId, table.expectedDeliveryDate),
    index('sale_orders_tenant_warehouse_idx').on(table.tenantId, table.warehouseId),
  ],
);

export const saleOrderItems = pgTable(
  'sale_order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    saleOrderId: uuid('sale_order_id')
      .notNull()
      .references(() => saleOrders.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),

    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    description: varchar('description', { length: 500 }),
    /** Overrides the header's warehouse for this line only — null means "use the header's". */
    warehouseId: uuid('warehouse_id').references(() => warehouses.id),
    quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
    uomId: uuid('uom_id').references(() => uoms.id),
    unitRate: numeric('unit_rate', { precision: 14, scale: 2 }).notNull(),
    discountPercent: numeric('discount_percent', { precision: 5, scale: 2 }).default('0').notNull(),

    // Derived server-side.
    discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    taxGroupId: uuid('tax_group_id').references(() => taxGroups.id),
    taxPercent: numeric('tax_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    lineTotal: numeric('line_total', { precision: 14, scale: 2 }).default('0').notNull(),

    /** Advanced by confirmSaleOrder(); drawn back down by dispatch/cancel. */
    reservedQuantity: numeric('reserved_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    /** Advanced by dispatchSaleOrder(); drives the order's PARTIALLY/FULLY_FULFILLED status. */
    dispatchedQuantity: numeric('dispatched_quantity', { precision: 14, scale: 4 }).default('0').notNull(),
    /** True once confirmation found insufficient available stock and the header allows backorders. */
    isBackordered: boolean('is_backordered').default(false).notNull(),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('sale_order_items_tenant_id_idx').on(table.tenantId),
    index('sale_order_items_order_idx').on(table.saleOrderId),
    index('sale_order_items_product_idx').on(table.tenantId, table.productId),
  ],
);

/** Append-only status trail — one row per transition, per spec §15. */
export const saleOrderStatusHistory = pgTable(
  'sale_order_status_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    saleOrderId: uuid('sale_order_id')
      .notNull()
      .references(() => saleOrders.id, { onDelete: 'cascade' }),
    /** Null only for the row logged at creation, which has no "from". */
    fromStatus: varchar('from_status', { length: 30 }),
    toStatus: varchar('to_status', { length: 30 }).notNull(),
    changedBy: uuid('changed_by'),
    changedAt: timestamp('changed_at', { withTimezone: true }).defaultNow().notNull(),
    remarks: varchar('remarks', { length: 500 }),
  },
  (table) => [
    index('sale_order_status_history_tenant_id_idx').on(table.tenantId),
    index('sale_order_status_history_order_idx').on(table.saleOrderId),
  ],
);

/** Append-only decision trail. One row per approver action, never updated — structural mirror of purchase_order_approvals. */
export const saleOrderApprovals = pgTable(
  'sale_order_approvals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    saleOrderId: uuid('sale_order_id')
      .notNull()
      .references(() => saleOrders.id, { onDelete: 'cascade' }),
    approvalLevel: integer('approval_level').notNull(),
    approverId: uuid('approver_id')
      .notNull()
      .references(() => users.id),
    decision: approvalDecisionEnum('decision').notNull(),
    comments: text('comments'),
    decidedAt: timestamp('decided_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('sale_order_approvals_tenant_id_idx').on(table.tenantId),
    index('sale_order_approvals_order_idx').on(table.saleOrderId),
  ],
);
