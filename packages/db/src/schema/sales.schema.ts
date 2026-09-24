import { boolean, date, index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { masterColumns, masterIndexes, territories, salesTeams } from './crm-masters.schema';
import { contacts, customerDivisions, customers } from './crm-customers.schema';
import { currencies, paymentTermsMaster } from './currency.schema';
import { deliveryTypes } from './logistics.schema';
import { opportunities } from './opportunities.schema';
import { warehouses } from './org-structure.schema';
import { products, taxGroups, uoms } from './product-masters.schema';
import { approvalDecisionEnum } from './purchase-orders.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/**
 * A Bill-To / Ship-To party exactly as it appeared on the printed document.
 * Held as a snapshot rather than joined at render time — see the columns that
 * use it on `sale_orders`.
 */
export interface PartyBlock {
  name: string;
  address: string;
  gstNumber?: string;
  pocName?: string;
  contactNumber?: string;
  email?: string;
}

/** One "M.O.Q. : 150 Nos" line in a quotation's SPECIAL TERMS block. */
export interface TermLine {
  label: string;
  value: string;
}

/** One entry in a quotation's "Queries to be addressed to" footer. */
export interface QueryContact {
  name: string;
  mobile?: string;
  email?: string;
}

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

    /** e.g. "BUDGETARY QUOTATION" vs a firm one — printed as the document's own heading. */
    documentTitle: varchar('document_title', { length: 100 }),
    /** The enquiry reference as the customer knows it, printed above the quotation number. */
    enquiryNumber: varchar('enquiry_number', { length: 100 }),
    /** The customer's own reference for this quotation, quoted back to them. */
    customerReference: varchar('customer_reference', { length: 100 }),
    /**
     * Validity as a number of days ("30 Days"), which is how it is offered and
     * printed. `validUntil` above stays the resolved date the expiry logic
     * uses — this is the wording, not a second source of truth.
     */
    validityDays: integer('validity_days'),
    /** The covering paragraph above the item table, editable per quotation. */
    introNote: text('intro_note'),
    /** The note printed beneath the totals block, e.g. "Actual deliverables based on mutual discussion". */
    footerNote: text('footer_note'),
    /**
     * The label:value block ("M.O.Q.", "F.O.B.", "Payment Term", …) printed as
     * SPECIAL TERMS & CONDITIONS. Ordered, arbitrary-length, and different on
     * almost every quotation, so it is held as an array rather than as a fixed
     * set of columns that would need a migration per new term.
     */
    specialTerms: jsonb('special_terms').$type<TermLine[]>().default([]).notNull(),
    /**
     * The numbered STANDARD TERMS & CONDITIONS list. Copied onto the quotation
     * when it is raised (usually from the tenant's default T&C set) rather
     * than referenced by id, so that editing the master later never rewrites
     * a quotation already sent to a customer.
     */
    standardTerms: jsonb('standard_terms').$type<string[]>().default([]).notNull(),
    /** The "Queries to be addressed to" contact list printed in the footer. */
    queryContacts: jsonb('query_contacts').$type<QueryContact[]>().default([]).notNull(),
    /** Second signature on the printed copy; `createdBy` is "prepared by". */
    checkedBy: uuid('checked_by').references(() => users.id),

    /**
     * The template version this document was last generated with (spec §21).
     * Plain uuid rather than an FK, matching this file's existing
     * provenance-link convention — a template may be retired long after the
     * documents printed from it, and those must stay reproducible.
     */
    templateVersionId: uuid('template_version_id'),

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
    /**
     * The exact quotation revision converted, and the negotiation that produced
     * it when there was one — spec §8/§9's "the Sales Order must reference
     * Quotation ID, Quotation Revision ID, Negotiation ID, Opportunity ID" for
     * complete traceability. Null when the order was raised without going
     * through a revisioned/negotiated quotation (e.g. created directly).
     */
    sourceQuotationRevisionId: uuid('source_quotation_revision_id'),
    sourceNegotiationId: uuid('source_negotiation_id'),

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

    /**
     * Bill-To / Ship-To exactly as printed, each { name, address, gstNumber,
     * pocName, contactNumber, email }. Snapshotted rather than re-derived from
     * the customer record at print time: a document reprinted two years later
     * must show the party details it was issued against, not whatever the
     * customer master says today. Same reasoning as quotation_revisions'
     * snapshot. `billingAddress`/`shippingAddress` above stay as the plain
     * text fallback every existing screen already reads.
     */
    billToParty: jsonb('bill_to_party').$type<PartyBlock>(),
    shipToParty: jsonb('ship_to_party').$type<PartyBlock>(),

    // --- Customer's own order references ------------------------------------
    /** The customer's PO number and its date — the single most-quoted reference on any real sale order. */
    customerPoNumber: varchar('customer_po_number', { length: 100 }),
    customerPoDate: date('customer_po_date'),
    /** The enquiry this order traces back to, as it was numbered on the enquiry document (distinct from sourceOpportunityId, which is the internal record). */
    enquiryNumber: varchar('enquiry_number', { length: 100 }),
    enquiryDate: date('enquiry_date'),
    amendmentReference: varchar('amendment_reference', { length: 100 }),
    /** Setup-Master classification (SINGLE / PARTIAL / …) — the master already existed, it was simply never linked to an order. */
    deliveryTypeId: uuid('delivery_type_id').references(() => deliveryTypes.id),
    /** Free text on purpose: real schedules read "3 MONTHS FROM DRG CONFIRMATION", which no date column can hold. */
    poScheduleDate: varchar('po_schedule_date', { length: 200 }),
    /** The date we commit to, as opposed to the customer's requested date in expectedDeliveryDate. */
    commitmentDate: date('commitment_date'),
    /** e.g. "TO BE BILLED", "Ex. Works" — distinct from paymentTermId. */
    deliveryTerm: varchar('delivery_term', { length: 200 }),

    // --- Contractual / compliance flags --------------------------------------
    /** Performance Bank Guarantee / Security Deposit required. */
    pbgPsdRequired: boolean('pbg_psd_required').default(false).notNull(),
    /** Liquidated Damages clause applies. */
    ldApplicable: boolean('ld_applicable').default(false).notNull(),
    /** Raw-material clearance required before production. */
    rmClearanceRequired: boolean('rm_clearance_required').default(false).notNull(),
    /** Pre-Dispatch Inspection required. */
    pdiRequired: boolean('pdi_required').default(false).notNull(),
    /** First Article Inspection required. */
    faiRequired: boolean('fai_required').default(false).notNull(),
    /** e.g. "12M+MR" — warranty months plus manufacturing-defect cover. */
    warrantyTerms: varchar('warranty_terms', { length: 200 }),
    drawingApprovalDate: date('drawing_approval_date'),
    swoNumber: varchar('swo_number', { length: 100 }),
    swoScheduleDate: date('swo_schedule_date'),
    pwoNumber: varchar('pwo_number', { length: 100 }),
    pwoScheduleDate: date('pwo_schedule_date'),
    /** Defence/PSU acceptance reference (DAPL). */
    dapNumber: varchar('dap_number', { length: 100 }),

    // --- Freight -------------------------------------------------------------
    /**
     * Freight expressed as a percentage of the goods subtotal, which is how it
     * is quoted in practice; `shippingCharge` above remains the resolved
     * amount the totals engine actually uses, derived from this when set.
     * Freight is frequently taxed at a different rate from the goods, so it
     * carries its own tax percent.
     */
    freightPercent: numeric('freight_percent', { precision: 5, scale: 2 }),
    freightTaxPercent: numeric('freight_tax_percent', { precision: 5, scale: 2 }),
    freightTaxAmount: numeric('freight_tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),

    /** Proforma invoice raised ahead of dispatch, where the payment terms need one. */
    proformaInvoiceNumber: varchar('proforma_invoice_number', { length: 100 }),
    proformaInvoiceDate: date('proforma_invoice_date'),
    /** The second signature on the printed sheet; `createdBy` is the "drafted by" half. */
    checkedBy: uuid('checked_by').references(() => users.id),

    /**
     * The template version this document was last generated with (spec §21).
     * Plain uuid rather than an FK, matching this file's existing
     * provenance-link convention — a template may be retired long after the
     * documents printed from it, and those must stay reproducible.
     */
    templateVersionId: uuid('template_version_id'),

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

/**
 * Which enquiries/opportunities a Sale Order fulfils.
 *
 * `sale_orders.sourceOpportunityId` records only the single deal an order was
 * started from; this table is what makes the real relationship expressible in
 * both directions — several opportunities consolidated into one order (a
 * customer's separate enquiries shipped together), and one opportunity split
 * across several orders (partial/staged delivery). The single column is kept
 * in step with the first link for backward compatibility.
 */
export const saleOrderOpportunities = pgTable(
  'sale_order_opportunities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    saleOrderId: uuid('sale_order_id')
      .notNull()
      .references(() => saleOrders.id, { onDelete: 'cascade' }),
    /** Plain uuid, not an FK — same provenance-link convention as `sale_orders.sourceOpportunityId`, which this table extends. */
    opportunityId: uuid('opportunity_id').notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('sale_order_opportunities_tenant_idx').on(table.tenantId),
    index('sale_order_opportunities_order_idx').on(table.saleOrderId),
    index('sale_order_opportunities_opportunity_idx').on(table.tenantId, table.opportunityId),
    uniqueIndex('sale_order_opportunities_pair_idx').on(table.saleOrderId, table.opportunityId),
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
