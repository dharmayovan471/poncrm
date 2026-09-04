import { date, index, integer, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { goodsReceiptNotes } from './grn.schema';
import { warehouses } from './org-structure.schema';
import { products, uoms } from './product-masters.schema';
import { purchaseInvoiceTypes, suppliers } from './purchase-masters.schema';
import { purchaseOrders } from './purchase-orders.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

export const invoiceStatusEnum = pgEnum('purchase_invoice_status', [
  'DRAFT',
  'RECEIVED',
  'VERIFIED',
  'PARTIALLY_PAID',
  'PAID',
  'CANCELLED',
]);

export const paymentMethodEnum = pgEnum('payment_method', ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'UPI', 'CARD', 'OTHER']);

/**
 * A supplier's bill for goods received. This is the document that creates a
 * payable — the purchase order is a commitment and the GRN is a physical
 * receipt, but neither is money owed until the supplier invoices for it.
 *
 * Tax is stored as separate CGST / SGST / IGST / Cess components rather than
 * one blended figure, because Indian GST returns require them apportioned and
 * a single total cannot be split back out reliably.
 */
export const purchaseInvoices = pgTable(
  'purchase_invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    /** Our internal number. The supplier's own number is `supplierInvoiceNumber`. */
    invoiceNumber: varchar('invoice_number', { length: 30 }).notNull(),
    supplierInvoiceNumber: varchar('supplier_invoice_number', { length: 50 }),
    invoiceDate: date('invoice_date').notNull(),
    /** Setup-Master classification only — optional, not read by any existing status flow. */
    invoiceTypeId: uuid('invoice_type_id').references(() => purchaseInvoiceTypes.id),
    dueDate: date('due_date'),

    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id),
    purchaseOrderId: uuid('purchase_order_id').references(() => purchaseOrders.id),
    grnId: uuid('grn_id').references(() => goodsReceiptNotes.id),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id),

    currency: varchar('currency', { length: 3 }).default('INR').notNull(),
    paymentTerms: varchar('payment_terms', { length: 50 }),
    creditDays: integer('credit_days').default(0),

    /**
     * Whether the supply crossed a state line. Decided server-side by
     * comparing the supplier's state with the company's, and it determines
     * whether tax lands in CGST+SGST or in IGST.
     */
    isInterState: numeric('is_inter_state', { precision: 1, scale: 0 }).default('0').notNull(),
    placeOfSupply: varchar('place_of_supply', { length: 100 }),

    // Every figure below is derived server-side from the line inputs.
    grossAmount: numeric('gross_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    taxableAmount: numeric('taxable_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    cgstAmount: numeric('cgst_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    sgstAmount: numeric('sgst_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    igstAmount: numeric('igst_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    cessAmount: numeric('cess_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    totalTaxAmount: numeric('total_tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    freightAmount: numeric('freight_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    otherCharges: numeric('other_charges', { precision: 14, scale: 2 }).default('0').notNull(),
    roundOff: numeric('round_off', { precision: 14, scale: 2 }).default('0').notNull(),
    invoiceTotal: numeric('invoice_total', { precision: 14, scale: 2 }).default('0').notNull(),

    /** Advanced by payment rows; drives the derived status. */
    paidAmount: numeric('paid_amount', { precision: 14, scale: 2 }).default('0').notNull(),

    status: invoiceStatusEnum('status').default('DRAFT').notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    verifiedById: uuid('verified_by_id').references(() => users.id),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: varchar('cancel_reason', { length: 500 }),

    /** Bumped whenever a verified invoice is amended, so old copies stay addressable. */
    documentVersion: integer('document_version').default(1).notNull(),
    notes: text('notes'),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('purchase_invoices_tenant_id_idx').on(table.tenantId),
    uniqueIndex('purchase_invoices_tenant_invoice_number_idx').on(table.tenantId, table.invoiceNumber),
    index('purchase_invoices_tenant_supplier_idx').on(table.tenantId, table.supplierId),
    index('purchase_invoices_tenant_status_idx').on(table.tenantId, table.status),
    index('purchase_invoices_tenant_date_idx').on(table.tenantId, table.invoiceDate),
    index('purchase_invoices_tenant_grn_idx').on(table.tenantId, table.grnId),
    // Supplier-outstanding queries filter on status and sum the balance.
    index('purchase_invoices_outstanding_idx').on(table.tenantId, table.supplierId, table.status),
  ],
);

export const purchaseInvoiceItems = pgTable(
  'purchase_invoice_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    purchaseInvoiceId: uuid('purchase_invoice_id')
      .notNull()
      .references(() => purchaseInvoices.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),

    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    description: varchar('description', { length: 500 }),
    /** Snapshotted onto the line — the product master may change later. */
    hsnSacCode: varchar('hsn_sac_code', { length: 20 }),

    quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
    uomId: uuid('uom_id').references(() => uoms.id),
    unitRate: numeric('unit_rate', { precision: 14, scale: 2 }).notNull(),
    discountPercent: numeric('discount_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    taxableAmount: numeric('taxable_amount', { precision: 14, scale: 2 }).default('0').notNull(),

    taxPercent: numeric('tax_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    cgstAmount: numeric('cgst_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    sgstAmount: numeric('sgst_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    igstAmount: numeric('igst_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    cessPercent: numeric('cess_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    cessAmount: numeric('cess_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    lineTotal: numeric('line_total', { precision: 14, scale: 2 }).default('0').notNull(),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('purchase_invoice_items_tenant_id_idx').on(table.tenantId),
    index('purchase_invoice_items_invoice_idx').on(table.purchaseInvoiceId),
    index('purchase_invoice_items_product_idx').on(table.tenantId, table.productId),
  ],
);

/** Append-only payment history. A correction is a negative-amount entry, not an edit. */
export const purchaseInvoicePayments = pgTable(
  'purchase_invoice_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    purchaseInvoiceId: uuid('purchase_invoice_id')
      .notNull()
      .references(() => purchaseInvoices.id, { onDelete: 'cascade' }),

    paymentDate: date('payment_date').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    method: paymentMethodEnum('method').default('BANK_TRANSFER').notNull(),
    referenceNumber: varchar('reference_number', { length: 60 }),
    remarks: varchar('remarks', { length: 500 }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('purchase_invoice_payments_tenant_id_idx').on(table.tenantId),
    index('purchase_invoice_payments_invoice_idx').on(table.purchaseInvoiceId),
    index('purchase_invoice_payments_tenant_date_idx').on(table.tenantId, table.paymentDate),
  ],
);