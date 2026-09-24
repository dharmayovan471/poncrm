export const SUPPLIER_STATUSES = ['ACTIVE', 'INACTIVE', 'BLOCKED'] as const;
export type SupplierStatus = (typeof SUPPLIER_STATUSES)[number];

export const PRODUCT_TYPES = ['GOODS', 'SERVICE', 'RAW_MATERIAL', 'CONSUMABLE', 'ASSET'] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

export const PO_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'PENDING_APPROVAL',
  'APPROVED',
  'PARTIALLY_RECEIVED',
  'FULLY_RECEIVED',
  'CLOSED',
  'CANCELLED',
] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

/** A PO may only be edited before it is locked in by approval. */
export const PO_EDITABLE_STATUSES = ['DRAFT', 'SUBMITTED', 'PENDING_APPROVAL'] as const;

/** Goods may only be received against a PO that has been approved and is not yet finished. */
export const PO_RECEIVABLE_STATUSES = ['APPROVED', 'PARTIALLY_RECEIVED'] as const;

export const GRN_STATUSES = ['DRAFT', 'POSTED', 'CANCELLED'] as const;
export type GrnStatus = (typeof GRN_STATUSES)[number];

export const REQUISITION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'CONVERTED_TO_RFQ',
  'CONVERTED_TO_PO',
  'CANCELLED',
] as const;
export type RequisitionStatus = (typeof REQUISITION_STATUSES)[number];

/** A requisition may only be edited before it is locked in by approval. */
export const REQUISITION_EDITABLE_STATUSES = ['DRAFT', 'SUBMITTED', 'PENDING_APPROVAL'] as const;

export const REQUISITION_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type RequisitionPriority = (typeof REQUISITION_PRIORITIES)[number];

export const RFQ_STATUSES = ['DRAFT', 'SENT', 'PARTIALLY_RESPONDED', 'RESPONDED', 'CLOSED', 'CANCELLED'] as const;
export type RfqStatus = (typeof RFQ_STATUSES)[number];

export const QUOTATION_STATUSES = [
  'RECEIVED',
  'UNDER_REVIEW',
  'SELECTED',
  'REJECTED',
  'CONVERTED_TO_PO',
  'EXPIRED',
] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const INVOICE_STATUSES = ['DRAFT', 'RECEIVED', 'VERIFIED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** An invoice may only be edited before it is verified. */
export const INVOICE_EDITABLE_STATUSES = ['DRAFT', 'RECEIVED'] as const;

/** Payment may only be recorded against an invoice that has been verified. */
export const INVOICE_PAYABLE_STATUSES = ['VERIFIED', 'PARTIALLY_PAID'] as const;

export const PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'UPI', 'CARD', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PURCHASE_RETURN_STATUSES = ['DRAFT', 'POSTED', 'CANCELLED'] as const;
export type PurchaseReturnStatus = (typeof PURCHASE_RETURN_STATUSES)[number];

export const RETURN_REASONS = [
  'DAMAGED',
  'DEFECTIVE',
  'WRONG_ITEM',
  'EXCESS_QUANTITY',
  'QUALITY_ISSUE',
  'EXPIRED',
  'OTHER',
] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

export const APPROVAL_DECISIONS = ['APPROVED', 'REJECTED'] as const;
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number];

/**
 * The full inventory transaction vocabulary. Only PURCHASE_RECEIPT is written
 * in this phase, but the enum is complete now so later phases add rows rather
 * than migrating a live stock ledger's enum type.
 */
export const STOCK_TXN_TYPES = [
  'OPENING_STOCK',
  'PURCHASE_RECEIPT',
  'PURCHASE_RETURN',
  'SALES_ISSUE',
  'SALES_RETURN',
  'STOCK_TRANSFER_IN',
  'STOCK_TRANSFER_OUT',
  'STOCK_ADJUSTMENT',
  'STOCK_CONSUMPTION',
  'STOCK_DAMAGE',
] as const;
export type StockTxnType = (typeof STOCK_TXN_TYPES)[number];

/** Document types backed by a gapless per-tenant number series. */
export const DOCUMENT_TYPES = [
  'REQUISITION',
  'RFQ',
  'SUPPLIER_QUOTATION',
  'PURCHASE_ORDER',
  'GRN',
  'PURCHASE_INVOICE',
  'PURCHASE_RETURN',
  'STOCK_ADJUSTMENT',
  'STOCK_TRANSFER',
  'STOCK_COUNT',
  'OPENING_STOCK',
  'SUPPLIER',
  'PRODUCT',
  'CUSTOMER',
  'OPPORTUNITY',
  'CAMPAIGN',
  'CAMPAIGN_EXPENSE',
  'LEAD',
  'SALES_QUOTATION',
  'SALE_ORDER',
  'DELIVERY',
  'SALES_INVOICE',
  'NEGOTIATION',
  'PROPOSAL',
  'EMPLOYEE',
  'PAYROLL_RUN',
  // HRMS phase 2 — every numbered HR document routes through the same
  // transaction-safe series as the rest of the product (spec §68).
  'PAYSLIP',
  'OD_REQUEST',
  'LEAVE_REQUEST',
  'PERMISSION_REQUEST',
  'OVERTIME',
  'EMPLOYEE_LOAN',
  'REIMBURSEMENT',
  'SALARY_REVISION',
  'FULL_AND_FINAL',
  'EMPLOYEE_MOVEMENT',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_NUMBER_PREFIXES: Record<DocumentType, string> = {
  REQUISITION: 'REQ',
  RFQ: 'RFQ',
  SUPPLIER_QUOTATION: 'SQ',
  PURCHASE_ORDER: 'PO',
  GRN: 'GRN',
  PURCHASE_INVOICE: 'PINV',
  PURCHASE_RETURN: 'PR',
  STOCK_ADJUSTMENT: 'ADJ',
  STOCK_TRANSFER: 'TRF',
  STOCK_COUNT: 'PSC',
  OPENING_STOCK: 'OPN',
  SUPPLIER: 'SUP',
  PRODUCT: 'PRD',
  CUSTOMER: 'CUST',
  OPPORTUNITY: 'OPP',
  CAMPAIGN: 'CMP',
  CAMPAIGN_EXPENSE: 'CEX',
  LEAD: 'LD',
  SALES_QUOTATION: 'QTN',
  SALE_ORDER: 'SO',
  DELIVERY: 'DLV',
  SALES_INVOICE: 'INV',
  NEGOTIATION: 'NEG',
  PROPOSAL: 'PRP',
  EMPLOYEE: 'EMP',
  PAYROLL_RUN: 'PAY',
  PAYSLIP: 'PS',
  OD_REQUEST: 'OD',
  LEAVE_REQUEST: 'LV',
  PERMISSION_REQUEST: 'PRM',
  OVERTIME: 'OT',
  EMPLOYEE_LOAN: 'LOAN',
  REIMBURSEMENT: 'REIM',
  SALARY_REVISION: 'SREV',
  FULL_AND_FINAL: 'FNF',
  EMPLOYEE_MOVEMENT: 'MVT',
};

/** The module groupings Document Number Configuration is scoped by — see `DOCUMENT_TYPE_MODULES`. */
export const NUMBER_CONFIG_MODULES = ['CRM', 'SALES', 'PURCHASE', 'INVENTORY', 'HRMS', 'MARKETING'] as const;
export type NumberConfigModule = (typeof NUMBER_CONFIG_MODULES)[number];

/**
 * The module that owns each document type's numbering configuration — a
 * CRM-only user may configure `LEAD`/`OPPORTUNITY`/`CUSTOMER` but not
 * `PURCHASE_ORDER`, etc. Purely a static classification (no DB column):
 * every document type is fixed at build time via `DOCUMENT_TYPES`, so this
 * is a derived constant, not configurable data. See `NUMBER_CONFIG_MODULES`
 * for the module codes and their matching `NUMBER_CONFIG_<MODULE>_*`
 * permissions in `permissions.ts`.
 */
export const DOCUMENT_TYPE_MODULES: Record<DocumentType, NumberConfigModule> = {
  REQUISITION: 'PURCHASE',
  RFQ: 'PURCHASE',
  SUPPLIER_QUOTATION: 'PURCHASE',
  PURCHASE_ORDER: 'PURCHASE',
  GRN: 'PURCHASE',
  PURCHASE_INVOICE: 'PURCHASE',
  PURCHASE_RETURN: 'PURCHASE',
  SUPPLIER: 'PURCHASE',
  PRODUCT: 'PURCHASE',
  STOCK_ADJUSTMENT: 'INVENTORY',
  STOCK_TRANSFER: 'INVENTORY',
  STOCK_COUNT: 'INVENTORY',
  OPENING_STOCK: 'INVENTORY',
  CUSTOMER: 'CRM',
  OPPORTUNITY: 'CRM',
  LEAD: 'CRM',
  NEGOTIATION: 'CRM',
  PROPOSAL: 'CRM',
  CAMPAIGN: 'MARKETING',
  CAMPAIGN_EXPENSE: 'MARKETING',
  SALES_QUOTATION: 'SALES',
  SALE_ORDER: 'SALES',
  DELIVERY: 'SALES',
  SALES_INVOICE: 'SALES',
  EMPLOYEE: 'HRMS',
  PAYROLL_RUN: 'HRMS',
  PAYSLIP: 'HRMS',
  OD_REQUEST: 'HRMS',
  LEAVE_REQUEST: 'HRMS',
  PERMISSION_REQUEST: 'HRMS',
  OVERTIME: 'HRMS',
  EMPLOYEE_LOAN: 'HRMS',
  REIMBURSEMENT: 'HRMS',
  SALARY_REVISION: 'HRMS',
  FULL_AND_FINAL: 'HRMS',
  EMPLOYEE_MOVEMENT: 'HRMS',
};

/** Free-text suggestions, not a DB enum — a Payment Terms master replaces these in a later phase. */
export const PAYMENT_TERMS = ['Net 15', 'Net 30', 'Net 45', 'Net 60', 'Net 90', 'Advance', 'Cash on Delivery'] as const;
