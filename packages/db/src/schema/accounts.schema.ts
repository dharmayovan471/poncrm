import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  date,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { tenants } from './tenants.schema';

/*
 * Accounts module: Tally-style double entry.
 *
 * Purely additive: nothing here is referenced by, or changes, any existing
 * Purchase / Sales / Inventory / HRMS table. Other modules' documents are
 * linked by (source_type, source_id) only, never by foreign key, so deleting
 * or reworking an accounting row can never block an existing flow.
 */

export const accNatureEnum = pgEnum('acc_nature', ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE']);
export const accLedgerKindEnum = pgEnum('acc_ledger_kind', ['GENERAL', 'CASH', 'BANK', 'SUPPLIER', 'CUSTOMER']);
export const accDrCrEnum = pgEnum('acc_dr_cr', ['DR', 'CR']);
export const accVoucherTypeEnum = pgEnum('acc_voucher_type', [
  'PURCHASE',
  'SALES',
  'PAYMENT',
  'RECEIPT',
  'DEBIT_NOTE',
  'CREDIT_NOTE',
  'EXPENSE',
  'CONTRA',
  'JOURNAL',
]);
export const accVoucherStatusEnum = pgEnum('acc_voucher_status', ['POSTED', 'CANCELLED']);
export const accExpenseStatusEnum = pgEnum('acc_expense_status', ['PAID', 'UNPAID', 'CANCELLED']);

/** One row per tenant, created the first time Accounts is used. */
export const accSettings = pgTable('acc_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id),
  /** Documents dated before this are not posted; opening balances stand in for them. */
  booksStartDate: date('books_start_date').notNull(),
  /** Where non-cash supplier payments / customer receipts are posted. */
  defaultBankLedgerId: uuid('default_bank_ledger_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedBy: uuid('updated_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const accGroups = pgTable(
  'acc_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 40 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    parentId: uuid('parent_id').references((): AnyPgColumn => accGroups.id),
    nature: accNatureEnum('nature').notNull(),
    /** Direct income/expense: sits in the Trading account, above gross profit. */
    isDirect: boolean('is_direct').default(false).notNull(),
    isSystem: boolean('is_system').default(false).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('acc_groups_tenant_idx').on(table.tenantId),
    uniqueIndex('acc_groups_tenant_code_idx').on(table.tenantId, table.code),
    uniqueIndex('acc_groups_tenant_name_idx').on(table.tenantId, table.name),
  ],
);

export const accLedgers = pgTable(
  'acc_ledgers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 40 }).notNull(),
    name: varchar('name', { length: 200 }).notNull(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => accGroups.id),
    kind: accLedgerKindEnum('kind').default('GENERAL').notNull(),
    /** Fixed role the posting engine looks the ledger up by (CASH, PURCHASE, INPUT_CGST...). */
    systemKey: varchar('system_key', { length: 40 }),
    /** supplier.id or customer.id for party ledgers. */
    partyId: uuid('party_id'),
    gstin: varchar('gstin', { length: 20 }),
    bankName: varchar('bank_name', { length: 150 }),
    accountNumber: varchar('account_number', { length: 50 }),
    ifsc: varchar('ifsc', { length: 20 }),
    branch: varchar('branch', { length: 150 }),
    openingBalance: numeric('opening_balance', { precision: 16, scale: 2 }).default('0').notNull(),
    openingType: accDrCrEnum('opening_type').default('DR').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    isSystem: boolean('is_system').default(false).notNull(),
    notes: varchar('notes', { length: 500 }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('acc_ledgers_tenant_idx').on(table.tenantId),
    index('acc_ledgers_tenant_group_idx').on(table.tenantId, table.groupId),
    uniqueIndex('acc_ledgers_tenant_code_idx').on(table.tenantId, table.code).where(sql`deleted_at is null`),
    uniqueIndex('acc_ledgers_tenant_system_key_idx')
      .on(table.tenantId, table.systemKey)
      .where(sql`system_key is not null and deleted_at is null`),
    uniqueIndex('acc_ledgers_tenant_party_idx')
      .on(table.tenantId, table.kind, table.partyId)
      .where(sql`party_id is not null and deleted_at is null`),
  ],
);

export const accVouchers = pgTable(
  'acc_vouchers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    voucherType: accVoucherTypeEnum('voucher_type').notNull(),
    voucherNumber: varchar('voucher_number', { length: 40 }).notNull(),
    voucherDate: date('voucher_date').notNull(),
    narration: varchar('narration', { length: 1000 }),
    referenceNumber: varchar('reference_number', { length: 100 }),
    /** The party (supplier/customer/creditor) the voucher is mainly about, for display. */
    partyLedgerId: uuid('party_ledger_id').references(() => accLedgers.id),
    amount: numeric('amount', { precision: 16, scale: 2 }).notNull(),
    /** Set when posted automatically from another module's document. */
    sourceType: varchar('source_type', { length: 40 }),
    sourceId: uuid('source_id'),
    sourceNumber: varchar('source_number', { length: 60 }),
    status: accVoucherStatusEnum('status').default('POSTED').notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: varchar('cancel_reason', { length: 500 }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('acc_vouchers_tenant_date_idx').on(table.tenantId, table.voucherDate),
    index('acc_vouchers_tenant_type_idx').on(table.tenantId, table.voucherType),
    uniqueIndex('acc_vouchers_tenant_number_idx').on(table.tenantId, table.voucherNumber),
    /** A source document can have at most one live voucher: posting twice is impossible. */
    uniqueIndex('acc_vouchers_tenant_source_idx')
      .on(table.tenantId, table.sourceType, table.sourceId)
      .where(sql`source_id is not null and status = 'POSTED'`),
  ],
);

export const accVoucherLines = pgTable(
  'acc_voucher_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    voucherId: uuid('voucher_id')
      .notNull()
      .references(() => accVouchers.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),
    ledgerId: uuid('ledger_id')
      .notNull()
      .references(() => accLedgers.id),
    debit: numeric('debit', { precision: 16, scale: 2 }).default('0').notNull(),
    credit: numeric('credit', { precision: 16, scale: 2 }).default('0').notNull(),
    narration: varchar('narration', { length: 500 }),
    /** Bank reconciliation: the date this entry appeared on the bank statement (bank ledgers only). */
    bankDate: date('bank_date'),
  },
  (table) => [
    index('acc_voucher_lines_voucher_idx').on(table.voucherId),
    index('acc_voucher_lines_tenant_ledger_idx').on(table.tenantId, table.ledgerId),
  ],
);

export const accExpenses = pgTable(
  'acc_expenses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    expenseNumber: varchar('expense_number', { length: 40 }).notNull(),
    expenseDate: date('expense_date').notNull(),
    expenseLedgerId: uuid('expense_ledger_id')
      .notNull()
      .references(() => accLedgers.id),
    payeeName: varchar('payee_name', { length: 200 }),
    billNumber: varchar('bill_number', { length: 60 }),
    billDate: date('bill_date'),
    taxableAmount: numeric('taxable_amount', { precision: 16, scale: 2 }).notNull(),
    gstPercent: numeric('gst_percent', { precision: 5, scale: 2 }).default('0').notNull(),
    isInterState: boolean('is_inter_state').default(false).notNull(),
    cgstAmount: numeric('cgst_amount', { precision: 16, scale: 2 }).default('0').notNull(),
    sgstAmount: numeric('sgst_amount', { precision: 16, scale: 2 }).default('0').notNull(),
    igstAmount: numeric('igst_amount', { precision: 16, scale: 2 }).default('0').notNull(),
    totalAmount: numeric('total_amount', { precision: 16, scale: 2 }).notNull(),
    status: accExpenseStatusEnum('status').notNull(),
    paidFromLedgerId: uuid('paid_from_ledger_id').references(() => accLedgers.id),
    creditorLedgerId: uuid('creditor_ledger_id').references(() => accLedgers.id),
    paidBy: varchar('paid_by', { length: 150 }),
    remarks: varchar('remarks', { length: 1000 }),
    voucherId: uuid('voucher_id').references(() => accVouchers.id),
    paymentVoucherId: uuid('payment_voucher_id').references(() => accVouchers.id),
    paidOn: date('paid_on'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: varchar('cancel_reason', { length: 500 }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('acc_expenses_tenant_date_idx').on(table.tenantId, table.expenseDate),
    index('acc_expenses_tenant_status_idx').on(table.tenantId, table.status),
    uniqueIndex('acc_expenses_tenant_number_idx').on(table.tenantId, table.expenseNumber),
  ],
);

/**
 * Documents from other modules that could not be posted (missing bank
 * ledger, unbalanced totals...). The document itself always saved; this is
 * the to-do list for the accountant, with a Re-post action.
 */
export const accPostingIssues = pgTable(
  'acc_posting_issues',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    sourceType: varchar('source_type', { length: 40 }).notNull(),
    sourceId: uuid('source_id').notNull(),
    sourceNumber: varchar('source_number', { length: 60 }),
    sourceDate: date('source_date'),
    message: varchar('message', { length: 1000 }).notNull(),
    attempts: integer('attempts').default(1).notNull(),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }).defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('acc_posting_issues_source_idx').on(table.tenantId, table.sourceType, table.sourceId)],
);

/**
 * Bill-wise settlement: how much of a bill (a PURCHASE / SALES / EXPENSE /
 * JOURNAL voucher on a party ledger) a payment, receipt, debit note, credit
 * note or journal settles. Only counted while both vouchers are POSTED, so
 * cancelling either side simply re-opens the bill. Whatever part of a party's
 * balance no bill accounts for is shown as "on account / advance".
 */
export const accBillAllocations = pgTable(
  'acc_bill_allocations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    /** The settling voucher (payment, receipt...). */
    voucherId: uuid('voucher_id')
      .notNull()
      .references(() => accVouchers.id, { onDelete: 'cascade' }),
    /** The bill being settled. */
    billVoucherId: uuid('bill_voucher_id')
      .notNull()
      .references(() => accVouchers.id),
    ledgerId: uuid('ledger_id')
      .notNull()
      .references(() => accLedgers.id),
    amount: numeric('amount', { precision: 16, scale: 2 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('acc_bill_allocations_pair_idx').on(table.voucherId, table.billVoucherId),
    index('acc_bill_allocations_bill_idx').on(table.tenantId, table.billVoucherId),
    index('acc_bill_allocations_ledger_idx').on(table.tenantId, table.ledgerId),
  ],
);
