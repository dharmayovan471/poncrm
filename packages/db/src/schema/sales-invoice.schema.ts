import { date, index, integer, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { customerDivisions, customers } from './crm-customers.schema';
import { deliveries } from './delivery.schema';
import { paymentMethodEnum } from './purchase-invoices.schema';
import { products, uoms, taxGroups } from './product-masters.schema';
import { saleOrders } from './sales.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

export const salesInvoiceStatusEnum = pgEnum('sales_invoice_status', [
  'DRAFT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'CANCELLED',
]);

/**
 * A bill issued to a customer against a (usually delivery-scoped) sale
 * order. Created and posted atomically — same immutable-on-post philosophy
 * as deliveries/GRN, not the mutable draft-then-verify flow purchase
 * invoices use — a correction is a future Sales Credit Note, never an edit.
 *
 * Tax is a single blended figure, matching sale_order_items/quotation_items
 * — sale orders never split CGST/SGST/IGST either, so this doesn't invent a
 * tax model the rest of Sales doesn't have.
 */
export const salesInvoices = pgTable(
  'sales_invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    invoiceNumber: varchar('invoice_number', { length: 30 }).notNull(),
    invoiceDate: date('invoice_date').notNull(),
    dueDate: date('due_date'),

    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    divisionId: uuid('division_id').references(() => customerDivisions.id),
    saleOrderId: uuid('sale_order_id')
      .notNull()
      .references(() => saleOrders.id),
    /** Set when this invoice bills a specific delivery — the whole-document guard against re-invoicing lives on this column. */
    deliveryId: uuid('delivery_id').references(() => deliveries.id),

    // Every figure below is derived server-side by recalculateSalesTotals().
    subtotal: numeric('subtotal', { precision: 14, scale: 2 }).default('0').notNull(),
    orderDiscountPercent: numeric('order_discount_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    orderDiscountAmount: numeric('order_discount_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    shippingCharge: numeric('shipping_charge', { precision: 14, scale: 2 }).default('0').notNull(),
    otherCharges: numeric('other_charges', { precision: 14, scale: 2 }).default('0').notNull(),
    roundOff: numeric('round_off', { precision: 14, scale: 2 }).default('0').notNull(),
    invoiceTotal: numeric('invoice_total', { precision: 14, scale: 2 }).default('0').notNull(),

    /** Advanced by payment rows; drives the derived status. */
    paidAmount: numeric('paid_amount', { precision: 14, scale: 2 }).default('0').notNull(),


    /**
     * The template version this document was last generated with (spec §21).
     * Plain uuid rather than an FK, matching this file's existing
     * provenance-link convention — a template may be retired long after the
     * documents printed from it, and those must stay reproducible.
     */
    templateVersionId: uuid('template_version_id'),

    status: salesInvoiceStatusEnum('status').default('DRAFT').notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: varchar('cancel_reason', { length: 500 }),
    notes: text('notes'),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('sales_invoices_tenant_id_idx').on(table.tenantId),
    uniqueIndex('sales_invoices_tenant_number_idx').on(table.tenantId, table.invoiceNumber),
    index('sales_invoices_tenant_customer_idx').on(table.tenantId, table.customerId),
    index('sales_invoices_tenant_status_idx').on(table.tenantId, table.status),
    index('sales_invoices_tenant_date_idx').on(table.tenantId, table.invoiceDate),
    index('sales_invoices_tenant_delivery_idx').on(table.tenantId, table.deliveryId),
    // Customer-outstanding queries filter on status and sum the balance.
    index('sales_invoices_outstanding_idx').on(table.tenantId, table.customerId, table.status),
  ],
);

export const salesInvoiceItems = pgTable(
  'sales_invoice_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    salesInvoiceId: uuid('sales_invoice_id')
      .notNull()
      .references(() => salesInvoices.id, { onDelete: 'cascade' }),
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
    taxGroupId: uuid('tax_group_id').references(() => taxGroups.id),
    taxPercent: numeric('tax_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    lineTotal: numeric('line_total', { precision: 14, scale: 2 }).default('0').notNull(),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('sales_invoice_items_tenant_id_idx').on(table.tenantId),
    index('sales_invoice_items_invoice_idx').on(table.salesInvoiceId),
    index('sales_invoice_items_product_idx').on(table.tenantId, table.productId),
  ],
);

/** Append-only payment history — structural copy of purchase_invoice_payments. */
export const salesInvoicePayments = pgTable(
  'sales_invoice_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    salesInvoiceId: uuid('sales_invoice_id')
      .notNull()
      .references(() => salesInvoices.id, { onDelete: 'cascade' }),

    paymentDate: date('payment_date').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    method: paymentMethodEnum('method').default('BANK_TRANSFER').notNull(),
    referenceNumber: varchar('reference_number', { length: 60 }),
    remarks: varchar('remarks', { length: 500 }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('sales_invoice_payments_tenant_id_idx').on(table.tenantId),
    index('sales_invoice_payments_invoice_idx').on(table.salesInvoiceId),
    index('sales_invoice_payments_tenant_date_idx').on(table.tenantId, table.paymentDate),
  ],
);
