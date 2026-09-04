import { date, index, integer, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { branches, warehouses } from './org-structure.schema';
import { products, uoms } from './product-masters.schema';
import { suppliers } from './purchase-masters.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

export const poStatusEnum = pgEnum('po_status', [
  'DRAFT',
  'SUBMITTED',
  'PENDING_APPROVAL',
  'APPROVED',
  'PARTIALLY_RECEIVED',
  'FULLY_RECEIVED',
  'CLOSED',
  'CANCELLED',
]);

export const approvalDecisionEnum = pgEnum('approval_decision', ['APPROVED', 'REJECTED']);

export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    poNumber: varchar('po_number', { length: 30 }).notNull(),
    poDate: date('po_date').notNull(),

    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id),
    supplierContact: varchar('supplier_contact', { length: 150 }),
    billingAddress: text('billing_address'),
    shippingAddress: text('shipping_address'),

    branchId: uuid('branch_id').references(() => branches.id),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    buyerId: uuid('buyer_id').references(() => users.id),

    currency: varchar('currency', { length: 3 }).default('INR').notNull(),
    paymentTerms: varchar('payment_terms', { length: 50 }),
    deliveryTerms: varchar('delivery_terms', { length: 255 }),
    expectedDeliveryDate: date('expected_delivery_date'),

    // Provenance: which requisition / RFQ / quotation this order came from.
    // Plain uuids rather than FKs — procurement.schema.ts already references
    // purchaseOrders (a quotation records the PO it became), so a reverse FK
    // here would make the two schema files circular.
    referenceRequisitionId: uuid('reference_requisition_id'),
    referenceRfqId: uuid('reference_rfq_id'),
    sourceQuotationId: uuid('source_quotation_id'),

    // Every one of these is derived server-side by recalculatePurchaseOrderTotals().
    // Client-supplied totals are discarded.
    grossAmount: numeric('gross_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    taxableAmount: numeric('taxable_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    freightAmount: numeric('freight_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    otherCharges: numeric('other_charges', { precision: 14, scale: 2 }).default('0').notNull(),
    roundOff: numeric('round_off', { precision: 14, scale: 2 }).default('0').notNull(),
    grandTotal: numeric('grand_total', { precision: 14, scale: 2 }).default('0').notNull(),

    status: poStatusEnum('status').default('DRAFT').notNull(),
    /** How many approval levels this PO's value requires, resolved at submit time. */
    requiredApprovalLevels: integer('required_approval_levels').default(1).notNull(),
    currentApprovalLevel: integer('current_approval_level').default(0).notNull(),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: varchar('cancel_reason', { length: 500 }),
    remarks: text('remarks'),

    /** 0 until the order is first amended; matches the latest amendmentNumber. */
    amendmentNumber: integer('amendment_number').default(0).notNull(),
    lastAmendedAt: timestamp('last_amended_at', { withTimezone: true }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('purchase_orders_tenant_id_idx').on(table.tenantId),
    uniqueIndex('purchase_orders_tenant_po_number_idx').on(table.tenantId, table.poNumber),
    index('purchase_orders_tenant_status_idx').on(table.tenantId, table.status),
    index('purchase_orders_tenant_supplier_idx').on(table.tenantId, table.supplierId),
    index('purchase_orders_tenant_date_idx').on(table.tenantId, table.poDate),
  ],
);

export const purchaseOrderItems = pgTable(
  'purchase_order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    purchaseOrderId: uuid('purchase_order_id')
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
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
    taxPercent: numeric('tax_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    freight: numeric('freight', { precision: 14, scale: 2 }).default('0').notNull(),
    lineTotal: numeric('line_total', { precision: 14, scale: 2 }).default('0').notNull(),

    /** Advanced by GRN posting; drives the PO's PARTIALLY/FULLY_RECEIVED status. */
    receivedQuantity: numeric('received_quantity', { precision: 14, scale: 4 }).default('0').notNull(),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('purchase_order_items_tenant_id_idx').on(table.tenantId),
    index('purchase_order_items_po_idx').on(table.purchaseOrderId),
    index('purchase_order_items_product_idx').on(table.tenantId, table.productId),
  ],
);

/** Append-only decision trail. One row per approver action, never updated. */
export const purchaseOrderApprovals = pgTable(
  'purchase_order_approvals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    purchaseOrderId: uuid('purchase_order_id')
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
    approvalLevel: integer('approval_level').notNull(),
    approverId: uuid('approver_id')
      .notNull()
      .references(() => users.id),
    decision: approvalDecisionEnum('decision').notNull(),
    comments: text('comments'),
    decidedAt: timestamp('decided_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('purchase_order_approvals_tenant_id_idx').on(table.tenantId),
    index('purchase_order_approvals_po_idx').on(table.purchaseOrderId),
  ],
);
