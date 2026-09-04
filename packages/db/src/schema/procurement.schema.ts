import { date, index, integer, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { branches, departments, warehouses } from './org-structure.schema';
import { products, uoms } from './product-masters.schema';
import { purchaseRequestTypes, suppliers } from './purchase-masters.schema';
import { purchaseOrders } from './purchase-orders.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

export const requisitionStatusEnum = pgEnum('requisition_status', [
  'DRAFT',
  'SUBMITTED',
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'CONVERTED_TO_RFQ',
  'CONVERTED_TO_PO',
  'CANCELLED',
]);

export const requisitionPriorityEnum = pgEnum('requisition_priority', ['LOW', 'NORMAL', 'HIGH', 'URGENT']);

export const rfqStatusEnum = pgEnum('rfq_status', [
  'DRAFT',
  'SENT',
  'PARTIALLY_RESPONDED',
  'RESPONDED',
  'CLOSED',
  'CANCELLED',
]);

export const quotationStatusEnum = pgEnum('quotation_status', [
  'RECEIVED',
  'UNDER_REVIEW',
  'SELECTED',
  'REJECTED',
  'CONVERTED_TO_PO',
  'EXPIRED',
]);

/* ------------------------------------------------------------------ */
/* Purchase Requisition — an internal request to buy (spec §5)         */
/* ------------------------------------------------------------------ */

export const purchaseRequisitions = pgTable(
  'purchase_requisitions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    prNumber: varchar('pr_number', { length: 30 }).notNull(),
    prDate: date('pr_date').notNull(),
    /** Setup-Master classification only — optional, not read by any existing status flow. */
    requestTypeId: uuid('request_type_id').references(() => purchaseRequestTypes.id),

    requestedById: uuid('requested_by_id').references(() => users.id),
    departmentId: uuid('department_id').references(() => departments.id),
    branchId: uuid('branch_id').references(() => branches.id),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id),
    requiredDate: date('required_date'),
    priority: requisitionPriorityEnum('priority').default('NORMAL').notNull(),
    remarks: text('remarks'),

    status: requisitionStatusEnum('status').default('DRAFT').notNull(),
    approvedById: uuid('approved_by_id').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvalComments: text('approval_comments'),
    rejectedReason: varchar('rejected_reason', { length: 500 }),

    /** Estimated only — the authoritative money lands on the PO. */
    estimatedValue: numeric('estimated_value', { precision: 14, scale: 2 }).default('0').notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('purchase_requisitions_tenant_id_idx').on(table.tenantId),
    uniqueIndex('purchase_requisitions_tenant_pr_number_idx').on(table.tenantId, table.prNumber),
    index('purchase_requisitions_tenant_status_idx').on(table.tenantId, table.status),
    index('purchase_requisitions_tenant_date_idx').on(table.tenantId, table.prDate),
  ],
);

export const purchaseRequisitionItems = pgTable(
  'purchase_requisition_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    purchaseRequisitionId: uuid('purchase_requisition_id')
      .notNull()
      .references(() => purchaseRequisitions.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),

    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    description: varchar('description', { length: 500 }),
    requestedQuantity: numeric('requested_quantity', { precision: 14, scale: 4 }).notNull(),
    uomId: uuid('uom_id').references(() => uoms.id),
    requiredDate: date('required_date'),
    estimatedRate: numeric('estimated_rate', { precision: 14, scale: 2 }).default('0').notNull(),
    estimatedAmount: numeric('estimated_amount', { precision: 14, scale: 2 }).default('0').notNull(),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('purchase_requisition_items_tenant_id_idx').on(table.tenantId),
    index('purchase_requisition_items_pr_idx').on(table.purchaseRequisitionId),
    index('purchase_requisition_items_product_idx').on(table.tenantId, table.productId),
  ],
);

/* ------------------------------------------------------------------ */
/* RFQ — one request, many suppliers (spec §6)                         */
/* ------------------------------------------------------------------ */

export const rfqs = pgTable(
  'rfqs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    rfqNumber: varchar('rfq_number', { length: 30 }).notNull(),
    rfqDate: date('rfq_date').notNull(),

    purchaseRequisitionId: uuid('purchase_requisition_id').references(() => purchaseRequisitions.id),
    requiredDate: date('required_date'),
    buyerId: uuid('buyer_id').references(() => users.id),
    currency: varchar('currency', { length: 3 }).default('INR').notNull(),
    terms: text('terms'),
    remarks: text('remarks'),

    status: rfqStatusEnum('status').default('DRAFT').notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('rfqs_tenant_id_idx').on(table.tenantId),
    uniqueIndex('rfqs_tenant_rfq_number_idx').on(table.tenantId, table.rfqNumber),
    index('rfqs_tenant_status_idx').on(table.tenantId, table.status),
    index('rfqs_tenant_pr_idx').on(table.tenantId, table.purchaseRequisitionId),
  ],
);

export const rfqItems = pgTable(
  'rfq_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    rfqId: uuid('rfq_id')
      .notNull()
      .references(() => rfqs.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),

    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    description: varchar('description', { length: 500 }),
    requestedQuantity: numeric('requested_quantity', { precision: 14, scale: 4 }).notNull(),
    uomId: uuid('uom_id').references(() => uoms.id),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('rfq_items_tenant_id_idx').on(table.tenantId),
    index('rfq_items_rfq_idx').on(table.rfqId),
    index('rfq_items_product_idx').on(table.tenantId, table.productId),
  ],
);

/** Which suppliers an RFQ was issued to, and whether each has responded. */
export const rfqSuppliers = pgTable(
  'rfq_suppliers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    rfqId: uuid('rfq_id')
      .notNull()
      .references(() => rfqs.id, { onDelete: 'cascade' }),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('rfq_suppliers_tenant_id_idx').on(table.tenantId),
    index('rfq_suppliers_rfq_idx').on(table.rfqId),
    // A supplier is invited to a given RFQ exactly once.
    uniqueIndex('rfq_suppliers_rfq_supplier_idx').on(table.rfqId, table.supplierId),
  ],
);

/* ------------------------------------------------------------------ */
/* Supplier Quotation — one supplier's priced response (spec §7)       */
/* ------------------------------------------------------------------ */

export const supplierQuotations = pgTable(
  'supplier_quotations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    quotationNumber: varchar('quotation_number', { length: 30 }).notNull(),
    quotationDate: date('quotation_date').notNull(),

    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id),
    rfqId: uuid('rfq_id').references(() => rfqs.id),
    /** The supplier's own reference on their quote document. */
    supplierReference: varchar('supplier_reference', { length: 50 }),
    validUntil: date('valid_until'),
    currency: varchar('currency', { length: 3 }).default('INR').notNull(),
    paymentTerms: varchar('payment_terms', { length: 50 }),
    deliveryTerms: varchar('delivery_terms', { length: 255 }),
    /** Lead time in days — a comparison axis alongside price. */
    deliveryDays: integer('delivery_days'),
    remarks: text('remarks'),

    // Derived server-side, exactly as on a PO.
    grossAmount: numeric('gross_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    taxableAmount: numeric('taxable_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    freightAmount: numeric('freight_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    otherCharges: numeric('other_charges', { precision: 14, scale: 2 }).default('0').notNull(),
    roundOff: numeric('round_off', { precision: 14, scale: 2 }).default('0').notNull(),
    grandTotal: numeric('grand_total', { precision: 14, scale: 2 }).default('0').notNull(),

    status: quotationStatusEnum('status').default('RECEIVED').notNull(),
    selectedAt: timestamp('selected_at', { withTimezone: true }),
    selectedById: uuid('selected_by_id').references(() => users.id),
    /** Set once this quotation has been turned into an order. */
    convertedPurchaseOrderId: uuid('converted_purchase_order_id').references(() => purchaseOrders.id),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('supplier_quotations_tenant_id_idx').on(table.tenantId),
    uniqueIndex('supplier_quotations_tenant_quotation_number_idx').on(table.tenantId, table.quotationNumber),
    index('supplier_quotations_tenant_rfq_idx').on(table.tenantId, table.rfqId),
    index('supplier_quotations_tenant_supplier_idx').on(table.tenantId, table.supplierId),
    index('supplier_quotations_tenant_status_idx').on(table.tenantId, table.status),
  ],
);

export const supplierQuotationItems = pgTable(
  'supplier_quotation_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    supplierQuotationId: uuid('supplier_quotation_id')
      .notNull()
      .references(() => supplierQuotations.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),

    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    description: varchar('description', { length: 500 }),
    quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
    uomId: uuid('uom_id').references(() => uoms.id),
    unitRate: numeric('unit_rate', { precision: 14, scale: 2 }).notNull(),
    discountPercent: numeric('discount_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    taxPercent: numeric('tax_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    freight: numeric('freight', { precision: 14, scale: 2 }).default('0').notNull(),
    lineTotal: numeric('line_total', { precision: 14, scale: 2 }).default('0').notNull(),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('supplier_quotation_items_tenant_id_idx').on(table.tenantId),
    index('supplier_quotation_items_quotation_idx').on(table.supplierQuotationId),
    index('supplier_quotation_items_product_idx').on(table.tenantId, table.productId),
  ],
);