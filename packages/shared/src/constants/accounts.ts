/**
 * Accounts module (Tally-style double entry).
 *
 * Every money event is a voucher whose lines balance (total debit = total
 * credit). All reports read from posted vouchers only.
 */

export const ACC_NATURES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
export type AccNature = (typeof ACC_NATURES)[number];

export const ACC_LEDGER_KINDS = ['GENERAL', 'CASH', 'BANK', 'SUPPLIER', 'CUSTOMER'] as const;
export type AccLedgerKind = (typeof ACC_LEDGER_KINDS)[number];

export const ACC_VOUCHER_TYPES = [
  'PURCHASE',
  'SALES',
  'PAYMENT',
  'RECEIPT',
  'DEBIT_NOTE',
  'CREDIT_NOTE',
  'EXPENSE',
  'CONTRA',
  'JOURNAL',
] as const;
export type AccVoucherType = (typeof ACC_VOUCHER_TYPES)[number];

export const ACC_VOUCHER_TYPE_LABELS: Record<AccVoucherType, string> = {
  PURCHASE: 'Purchase',
  SALES: 'Sales',
  PAYMENT: 'Payment',
  RECEIPT: 'Receipt',
  DEBIT_NOTE: 'Debit Note',
  CREDIT_NOTE: 'Credit Note',
  EXPENSE: 'Expense',
  CONTRA: 'Contra',
  JOURNAL: 'Journal',
};

/** Number prefix per voucher type, e.g. EXP-00001. */
export const ACC_VOUCHER_PREFIXES: Record<AccVoucherType, string> = {
  PURCHASE: 'PUR',
  SALES: 'SAL',
  PAYMENT: 'PMT',
  RECEIPT: 'RCT',
  DEBIT_NOTE: 'DN',
  CREDIT_NOTE: 'CN',
  EXPENSE: 'EXP',
  CONTRA: 'CTR',
  JOURNAL: 'JV',
};

/** Documents in other modules that post a voucher automatically. */
export const ACC_SOURCE_TYPES = [
  'PURCHASE_INVOICE',
  'PURCHASE_PAYMENT',
  'PURCHASE_RETURN',
  'SALES_INVOICE',
  'SALES_PAYMENT',
  'EXPENSE',
  'EXPENSE_PAYMENT',
] as const;
export type AccSourceType = (typeof ACC_SOURCE_TYPES)[number];

export const ACC_SOURCE_TYPE_LABELS: Record<AccSourceType, string> = {
  PURCHASE_INVOICE: 'Purchase Invoice',
  PURCHASE_PAYMENT: 'Supplier Payment',
  PURCHASE_RETURN: 'Purchase Return',
  SALES_INVOICE: 'Sales Invoice',
  SALES_PAYMENT: 'Customer Receipt',
  EXPENSE: 'Expense',
  EXPENSE_PAYMENT: 'Expense Payment',
};

export const ACC_EXPENSE_STATUSES = ['PAID', 'UNPAID', 'CANCELLED'] as const;
export type AccExpenseStatus = (typeof ACC_EXPENSE_STATUSES)[number];

export const ACC_GST_RATES = [0, 5, 12, 18, 28] as const;
