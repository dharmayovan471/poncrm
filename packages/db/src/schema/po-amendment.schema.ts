import { index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { purchaseOrders } from './purchase-orders.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

export const amendmentChangeTypeEnum = pgEnum('amendment_change_type', ['ADDED', 'REMOVED', 'MODIFIED']);
export const amendmentScopeEnum = pgEnum('amendment_scope', ['HEADER', 'ITEM']);

/**
 * An amendment is provisional until the re-approval it triggers succeeds.
 * Rejecting the re-approval rolls the order back to this amendment's snapshot,
 * so unapproved terms can never sit on an order that is open for receipt.
 */
export const amendmentStatusEnum = pgEnum('po_amendment_status', ['PENDING_APPROVAL', 'ACCEPTED', 'REVERTED']);

/**
 * One row per amendment of an approved purchase order.
 *
 * The amendment carries a full JSON snapshot of the order **as it stood before
 * the change**, not a diff. A diff alone cannot reconstruct a historical
 * version — replaying it depends on every earlier diff being complete and on
 * the field set never changing. The snapshot is what makes "show me version 2"
 * answerable years later; the change rows exist to make the diff *readable*,
 * not to be the system of record.
 */
export const purchaseOrderAmendments = pgTable(
  'purchase_order_amendments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    purchaseOrderId: uuid('purchase_order_id')
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
    /** 1 for the first amendment; the PO itself is version 0. */
    amendmentNumber: integer('amendment_number').notNull(),
    reason: text('reason').notNull(),

    /** The order and its lines exactly as they were before this amendment. */
    snapshot: jsonb('snapshot').notNull(),

    grandTotalBefore: numeric('grand_total_before', { precision: 14, scale: 2 }).notNull(),
    grandTotalAfter: numeric('grand_total_after', { precision: 14, scale: 2 }).notNull(),
    /** Status the order held before amending, so the trail shows what was disturbed. */
    statusBefore: varchar('status_before', { length: 30 }).notNull(),

    status: amendmentStatusEnum('status').default('PENDING_APPROVAL').notNull(),
    revertedAt: timestamp('reverted_at', { withTimezone: true }),

    amendedBy: uuid('amended_by')
      .notNull()
      .references(() => users.id),
    amendedAt: timestamp('amended_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('po_amendments_tenant_id_idx').on(table.tenantId),
    index('po_amendments_po_idx').on(table.purchaseOrderId),
    uniqueIndex('po_amendments_po_number_idx').on(table.purchaseOrderId, table.amendmentNumber),
  ],
);

/** Human-readable field-level diff for one amendment. Append-only. */
export const purchaseOrderAmendmentChanges = pgTable(
  'purchase_order_amendment_changes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    amendmentId: uuid('amendment_id')
      .notNull()
      .references(() => purchaseOrderAmendments.id, { onDelete: 'cascade' }),

    scope: amendmentScopeEnum('scope').notNull(),
    changeType: amendmentChangeTypeEnum('change_type').notNull(),
    /** Null for header changes; the line's position for item changes. */
    lineNumber: integer('line_number'),
    /** Denormalised so the trail stays readable if the product is later renamed. */
    productName: varchar('product_name', { length: 255 }),

    fieldName: varchar('field_name', { length: 60 }).notNull(),
    fieldLabel: varchar('field_label', { length: 80 }).notNull(),
    oldValue: text('old_value'),
    newValue: text('new_value'),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('po_amendment_changes_tenant_id_idx').on(table.tenantId),
    index('po_amendment_changes_amendment_idx').on(table.amendmentId),
  ],
);
