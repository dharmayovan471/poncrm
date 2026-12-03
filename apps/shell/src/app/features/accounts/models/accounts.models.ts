import type { AccLedgerKind, AccNature, AccVoucherType } from '@pon/shared';

type Money = string;

export interface AccGroup {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  nature: AccNature;
  isDirect: boolean;
  isSystem: boolean;
  sortOrder: number;
  ledgerCount: number;
}

export interface AccLedger {
  id: string;
  code: string;
  name: string;
  groupId: string;
  groupName: string;
  groupCode: string;
  nature: AccNature;
  kind: AccLedgerKind;
  systemKey: string | null;
  partyId: string | null;
  gstin: string | null;
  bankName: string | null;
  accountNumber: string | null;
  ifsc: string | null;
  branch: string | null;
  openingBalance: Money;
  openingType: 'DR' | 'CR';
  isActive: boolean;
  isSystem: boolean;
  notes: string | null;
  /** Signed: positive = Dr. */
  balance: Money;
}

export interface AccSettings {
  tenantId: string;
  booksStartDate: string;
  defaultBankLedgerId: string | null;
  defaultBankLedgerName: string | null;
}

export interface AccSummary {
  monthStart: string;
  today: string;
  cashAndBank: Array<{ id: string; name: string; kind: string; balance: Money }>;
  month: { sales: Money; purchases: Money; expenses: Money };
  receivable: Money;
  payable: Money;
  unpostedDocuments: number;
}

export interface OpeningBalances {
  rows: AccLedger[];
  totalDr: Money;
  totalCr: Money;
  difference: Money;
}

export interface AccExpense {
  id: string;
  expenseNumber: string;
  expenseDate: string;
  expenseLedgerId: string;
  expenseLedgerName: string;
  payeeName: string | null;
  billNumber: string | null;
  billDate: string | null;
  taxableAmount: Money;
  gstPercent: Money;
  isInterState: boolean;
  cgstAmount: Money;
  sgstAmount: Money;
  igstAmount: Money;
  totalAmount: Money;
  status: 'PAID' | 'UNPAID' | 'CANCELLED';
  paidFromLedgerId: string | null;
  paidFromLedgerName: string | null;
  creditorLedgerId: string | null;
  creditorLedgerName: string | null;
  paidBy: string | null;
  paidOn: string | null;
  remarks: string | null;
  voucherId: string | null;
  paymentVoucherId: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export interface ExpenseList {
  items: AccExpense[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  summary: { amount: Money; unpaid: Money };
}

export interface DayBookVoucher {
  id: string;
  voucherType: AccVoucherType;
  voucherNumber: string;
  voucherDate: string;
  narration: string | null;
  referenceNumber: string | null;
  amount: Money;
  status: 'POSTED' | 'CANCELLED';
  sourceType: string | null;
  sourceNumber: string | null;
  partyName: string | null;
}

export interface DayBook {
  from: string;
  to: string;
  vouchers: DayBookVoucher[];
  total: Money;
}

export interface VoucherDetail extends DayBookVoucher {
  sourceId: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  lines: Array<{ id: string; lineNumber: number; ledgerId: string; ledgerName: string; debit: Money; credit: Money; narration: string | null }>;
}

export interface LedgerStatement {
  ledger: { id: string; code: string; name: string; kind: string; groupName: string; openingBalance: Money; openingType: 'DR' | 'CR' };
  from: string;
  to: string;
  opening: Money;
  totalDebit: Money;
  totalCredit: Money;
  closing: Money;
  lines: Array<{
    voucherId: string;
    voucherNumber: string;
    voucherType: AccVoucherType;
    voucherDate: string;
    narration: string | null;
    referenceNumber: string | null;
    against: string | null;
    debit: Money;
    credit: Money;
    balance: Money;
  }>;
}

export interface TrialBalance {
  from: string;
  to: string;
  groups: Array<{
    groupId: string;
    groupName: string;
    nature: AccNature;
    closingDr: Money;
    closingCr: Money;
    rows: Array<{ ledgerId: string; code: string; name: string; opening: Money; debit: Money; credit: Money; closing: Money }>;
  }>;
  totals: { opening: Money; debit: Money; credit: Money; closingDr: Money; closingCr: Money };
  openingDifference: Money;
}

export interface PlSection {
  groupName: string;
  amount: Money;
  ledgers: Array<{ ledgerId: string; name: string; amount: Money }>;
}

export interface ProfitLoss {
  from: string;
  to: string;
  trading: { openingStock: Money; closingStock: Money; directExpenses: PlSection[]; directIncomes: PlSection[]; grossProfit: Money };
  profitAndLoss: { indirectExpenses: PlSection[]; indirectIncomes: PlSection[]; netProfit: Money };
  warnings: { grnsNotInvoiced: number; deliveriesNotInvoiced: number; unpostedDocuments: number };
}

export interface PostingIssue {
  id: string;
  sourceType: string;
  sourceId: string;
  sourceNumber: string | null;
  sourceDate: string | null;
  message: string;
  attempts: number;
  lastAttemptAt: string;
  resolvedAt: string | null;
}
