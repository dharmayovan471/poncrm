import type { AccAgeingBucket, AccLedgerKind, AccNature, AccVoucherType } from '@pon/shared';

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
  /** Entered by hand in Accounts (can be cancelled here). */
  isManual: boolean;
  lines: Array<{ id: string; lineNumber: number; ledgerId: string; ledgerName: string; debit: Money; credit: Money; narration: string | null }>;
  /** Bills this voucher settles. */
  settles: Array<{ billVoucherId: string; billNumber: string; ledgerName: string; amount: Money; billCancelled: boolean }>;
  /** Payments/receipts that settle this voucher (when it is a bill). */
  settledBy: Array<{ voucherId: string; voucherNumber: string; voucherType: AccVoucherType; voucherDate: string; amount: Money; cancelled: boolean }>;
}

export interface OpenBill {
  billVoucherId: string;
  ledgerId: string;
  voucherType: AccVoucherType;
  voucherNumber: string;
  billNumber: string;
  referenceNumber: string | null;
  narration: string | null;
  billDate: string;
  dueDate: string;
  ageDays: number;
  overdueDays: number;
  bucket: AccAgeingBucket;
  amount: Money;
  settled: Money;
  pending: Money;
}

export interface OutstandingParty {
  ledgerId: string;
  code: string;
  name: string;
  groupName: string;
  billCount: number;
  buckets: Record<AccAgeingBucket, Money>;
  pendingBills: Money;
  overdue: Money;
  onAccount: Money;
  balance: Money;
  oldestBillDate: string | null;
}

export interface Outstanding {
  side: 'PAYABLE' | 'RECEIVABLE';
  asOf: string;
  parties: OutstandingParty[];
  totals: { buckets: Record<AccAgeingBucket, Money>; pendingBills: Money; overdue: Money; onAccount: Money; balance: Money };
}

export interface BalanceSheetNode {
  groupId: string;
  name: string;
  amount: Money;
  ledgers: Array<{ ledgerId: string; name: string; amount: Money }>;
  children: BalanceSheetNode[];
}

export interface BalanceSheet {
  asOf: string;
  from: string;
  liabilities: BalanceSheetNode[];
  assets: BalanceSheetNode[];
  netProfit: Money;
  closingStock: Money;
  openingStock: Money;
  difference: Money;
  totalLiabilities: Money;
  totalAssets: Money;
  warnings: { grnsNotInvoiced: number; deliveriesNotInvoiced: number; unpostedDocuments: number };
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

export interface VoucherPrintData {
  voucher: VoucherDetail;
  company: {
    companyName: string;
    legalName: string | null;
    email: string | null;
    mobile: string | null;
    addressLine1: string | null;
    addressLine2: string | null;
    city: string | null;
    state: string | null;
    postalCode: string | null;
    taxGstNumber: string | null;
    logoUrl: string | null;
  } | null;
  preparedBy: string | null;
}

export interface GstDoc {
  voucherId: string;
  voucherType: AccVoucherType;
  voucherNumber: string;
  documentNumber: string;
  voucherDate: string;
  partyName: string | null;
  gstin: string | null;
  taxable: Money;
  cgst: Money;
  sgst: Money;
  igst: Money;
  cess: Money;
  totalTax: Money;
}

export interface GstSummary {
  from: string;
  to: string;
  output: { cgst: Money; sgst: Money; igst: Money; total: Money };
  input: { cgst: Money; sgst: Money; igst: Money; cess: Money; total: Money };
  net: { cgst: Money; sgst: Money; igst: Money; total: Money };
  byType: Array<{ voucherType: AccVoucherType; direction: 'OUTWARD' | 'INWARD'; count: number; taxable: Money; cgst: Money; sgst: Money; igst: Money; cess: Money }>;
  outward: GstDoc[];
  inward: GstDoc[];
}

export interface TdsEntry {
  voucherId: string;
  voucherType: AccVoucherType;
  voucherNumber: string;
  voucherDate: string;
  partyName: string | null;
  narration: string | null;
  referenceNumber: string | null;
  gross: Money;
  tds: Money;
}

export interface TdsReport {
  side: 'PAYABLE' | 'RECEIVABLE';
  from: string;
  to: string;
  ledgerId: string;
  opening: Money;
  deducted: Money;
  settled: Money;
  closing: Money;
  parties: Array<{ ledgerId: string | null; name: string; count: number; gross: Money; tds: Money }>;
  deductions: TdsEntry[];
  settlements: TdsEntry[];
}

export interface BankRecoItem {
  lineId: string;
  voucherId: string;
  voucherType: AccVoucherType;
  voucherNumber: string;
  voucherDate: string;
  narration: string | null;
  referenceNumber: string | null;
  against: string | null;
  deposit: Money;
  withdrawal: Money;
  bankDate: string | null;
  pending: boolean;
}

export interface BankReco {
  ledger: { id: string; name: string; bankName: string | null; accountNumber: string | null };
  asOf: string;
  bookBalance: Money;
  depositsNotCleared: Money;
  paymentsNotCleared: Money;
  bankBalance: Money;
  items: BankRecoItem[];
}
