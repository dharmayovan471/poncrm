/**
 * Document Template Configuration — the vocabulary shared by the designer UI,
 * the API and the renderer (spec §13–23).
 *
 * A template is a *layout*, never content: it says which sections appear, in
 * what order, under what condition, and which fields each one shows. The words
 * and numbers come from the document being printed, resolved through the field
 * library below. That split is what lets one template serve every quotation.
 */

export const TEMPLATE_DOCUMENT_TYPES = ['PROPOSAL', 'QUOTATION', 'SALE_ORDER', 'INVOICE', 'PAYSLIP'] as const;
export type TemplateDocumentType = (typeof TEMPLATE_DOCUMENT_TYPES)[number];

export const TEMPLATE_DOCUMENT_TYPE_LABELS: Record<TemplateDocumentType, string> = {
  PROPOSAL: 'Proposal',
  QUOTATION: 'Quotation',
  SALE_ORDER: 'Sale Order',
  INVOICE: 'Invoice',
  PAYSLIP: 'Payslip',
};

export const TEMPLATE_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number];

export const TEMPLATE_PAGE_SIZES = ['A4', 'LETTER', 'LEGAL'] as const;
export type TemplatePageSize = (typeof TEMPLATE_PAGE_SIZES)[number];

export const TEMPLATE_ORIENTATIONS = ['PORTRAIT', 'LANDSCAPE'] as const;
export type TemplateOrientation = (typeof TEMPLATE_ORIENTATIONS)[number];

export const TEMPLATE_ALIGNMENTS = ['LEFT', 'CENTER', 'RIGHT'] as const;
export type TemplateAlignment = (typeof TEMPLATE_ALIGNMENTS)[number];

// ---------------------------------------------------------------------------
// Sections — the draggable blocks of §15/§16
// ---------------------------------------------------------------------------

export const TEMPLATE_SECTION_KINDS = [
  'COMPANY_HEADER',
  'DOCUMENT_META',
  'CUSTOMER_INFO',
  'BILLING_ADDRESS',
  'SHIPPING_ADDRESS',
  'INTRO_NOTE',
  'PRODUCT_TABLE',
  'COMMERCIAL_SUMMARY',
  'AMOUNT_IN_WORDS',
  'SPECIAL_TERMS',
  'STANDARD_TERMS',
  'PAYMENT_TERMS',
  'DELIVERY_TERMS',
  'BANK_DETAILS',
  'TAX_INFORMATION',
  'QUERY_CONTACTS',
  'FOOTER_NOTE',
  'SIGNATURE',
  'CUSTOM_TEXT',
] as const;
export type TemplateSectionKind = (typeof TEMPLATE_SECTION_KINDS)[number];

export interface TemplateSectionMeta {
  kind: TemplateSectionKind;
  label: string;
  /** One line explaining what it puts on the page, shown in the designer palette. */
  hint: string;
  /** Which document types the section is offered for. Empty means all of them. */
  documentTypes?: TemplateDocumentType[];
  /** PRODUCT_TABLE carries columns; field-grid sections carry fields; CUSTOM_TEXT carries body text. */
  shape: 'FIELD_GRID' | 'TABLE' | 'TEXT' | 'FIXED';
}

export const TEMPLATE_SECTION_LIBRARY: TemplateSectionMeta[] = [
  { kind: 'COMPANY_HEADER', label: 'Company Header', hint: 'Logo, company name, address, GSTIN and contact details.', shape: 'FIELD_GRID' },
  { kind: 'DOCUMENT_META', label: 'Document Details', hint: 'Document title, number, date, validity and references.', shape: 'FIELD_GRID' },
  { kind: 'CUSTOMER_INFO', label: 'Customer Information', hint: 'Customer name, code, division and contact person.', shape: 'FIELD_GRID' },
  { kind: 'BILLING_ADDRESS', label: 'Billing Address', hint: 'Bill-to party with GST number and point of contact.', shape: 'FIELD_GRID' },
  { kind: 'SHIPPING_ADDRESS', label: 'Shipping Address', hint: 'Ship-to party, when goods go elsewhere.', shape: 'FIELD_GRID' },
  { kind: 'INTRO_NOTE', label: 'Opening Note', hint: 'The salutation and covering sentence above the items.', shape: 'TEXT' },
  { kind: 'PRODUCT_TABLE', label: 'Product Table', hint: 'The line items, with the columns you choose.', shape: 'TABLE' },
  { kind: 'COMMERCIAL_SUMMARY', label: 'Commercial Summary', hint: 'Subtotal, discount, freight, tax, roundoff and grand total.', shape: 'FIELD_GRID' },
  { kind: 'AMOUNT_IN_WORDS', label: 'Amount in Words', hint: 'The grand total spelled out, generated from the figure.', shape: 'FIXED' },
  { kind: 'SPECIAL_TERMS', label: 'Special Terms & Conditions', hint: 'The label:value block — M.O.Q., F.O.B., payment term.', shape: 'FIXED' },
  { kind: 'STANDARD_TERMS', label: 'Standard Terms & Conditions', hint: 'The numbered boilerplate clause list.', shape: 'FIXED' },
  { kind: 'PAYMENT_TERMS', label: 'Payment Terms', hint: 'Payment terms agreed on this document.', shape: 'FIXED' },
  { kind: 'DELIVERY_TERMS', label: 'Delivery Terms', hint: 'Delivery term, schedule and commitment date.', shape: 'FIELD_GRID' },
  { kind: 'BANK_DETAILS', label: 'Bank Details', hint: 'Account name, number, IFSC and branch.', shape: 'FIELD_GRID' },
  { kind: 'TAX_INFORMATION', label: 'Tax Information', hint: 'GSTIN, PAN and HSN summary.', shape: 'FIELD_GRID' },
  { kind: 'QUERY_CONTACTS', label: 'Queries To Be Addressed To', hint: 'The named people a customer should call.', shape: 'FIXED' },
  { kind: 'FOOTER_NOTE', label: 'Closing Note', hint: 'A closing line such as "Thank you for your business support".', shape: 'TEXT' },
  { kind: 'SIGNATURE', label: 'Signature Block', hint: 'Prepared by / Checked by / Approved by, with space to sign.', shape: 'FIELD_GRID' },
  { kind: 'CUSTOM_TEXT', label: 'Custom Text', hint: 'Free text of your own, with placeholders allowed.', shape: 'TEXT' },
];

// ---------------------------------------------------------------------------
// Field library — §17. Users pick from this, never type a column name.
// ---------------------------------------------------------------------------

export interface TemplateFieldMeta {
  /** The placeholder token, written {{token}} in text. */
  token: string;
  label: string;
  group: string;
  type: 'TEXT' | 'NUMBER' | 'MONEY' | 'DATE' | 'BOOLEAN';
  /** Omitted means the field is available on every document type. */
  documentTypes?: TemplateDocumentType[];
}

/** Fields resolved once per document. */
export const TEMPLATE_FIELD_LIBRARY: TemplateFieldMeta[] = [
  // Company
  { token: 'CompanyName', label: 'Company Name', group: 'Company', type: 'TEXT' },
  { token: 'CompanyLegalName', label: 'Company Legal Name', group: 'Company', type: 'TEXT' },
  { token: 'CompanyTagline', label: 'Company Tagline', group: 'Company', type: 'TEXT' },
  { token: 'CompanyAddress', label: 'Company Address', group: 'Company', type: 'TEXT' },
  { token: 'CompanyPhone', label: 'Company Phone', group: 'Company', type: 'TEXT' },
  { token: 'CompanyLandline', label: 'Company Landline', group: 'Company', type: 'TEXT' },
  { token: 'CompanyEmail', label: 'Company Email', group: 'Company', type: 'TEXT' },
  { token: 'CompanyGstin', label: 'Company GSTIN', group: 'Company', type: 'TEXT' },
  { token: 'CompanyPan', label: 'Company PAN', group: 'Company', type: 'TEXT' },
  { token: 'CompanyHsnCode', label: 'Company HSN Code', group: 'Company', type: 'TEXT' },
  { token: 'CompanyGemSellerId', label: 'GEM Seller ID', group: 'Company', type: 'TEXT' },
  { token: 'CompanyWebsite', label: 'Company Website', group: 'Company', type: 'TEXT' },

  // Customer
  { token: 'CustomerName', label: 'Customer Name', group: 'Customer', type: 'TEXT' },
  { token: 'CustomerCode', label: 'Customer Code', group: 'Customer', type: 'TEXT' },
  { token: 'CustomerGstin', label: 'Customer GSTIN', group: 'Customer', type: 'TEXT' },
  { token: 'CustomerAddress', label: 'Customer Address', group: 'Customer', type: 'TEXT' },
  { token: 'CustomerPhone', label: 'Customer Phone', group: 'Customer', type: 'TEXT' },
  { token: 'CustomerEmail', label: 'Customer Email', group: 'Customer', type: 'TEXT' },
  { token: 'ContactPerson', label: 'Contact Person', group: 'Customer', type: 'TEXT' },
  { token: 'DivisionName', label: 'Division Name', group: 'Customer', type: 'TEXT' },

  // Addresses
  { token: 'BillToName', label: 'Bill To — Name', group: 'Addresses', type: 'TEXT' },
  { token: 'BillToAddress', label: 'Bill To — Address', group: 'Addresses', type: 'TEXT' },
  { token: 'BillToGstin', label: 'Bill To — GSTIN', group: 'Addresses', type: 'TEXT' },
  { token: 'BillToContact', label: 'Bill To — Contact', group: 'Addresses', type: 'TEXT' },
  { token: 'ShipToName', label: 'Ship To — Name', group: 'Addresses', type: 'TEXT' },
  { token: 'ShipToAddress', label: 'Ship To — Address', group: 'Addresses', type: 'TEXT' },
  { token: 'ShipToGstin', label: 'Ship To — GSTIN', group: 'Addresses', type: 'TEXT' },
  { token: 'ShipToContact', label: 'Ship To — Contact', group: 'Addresses', type: 'TEXT' },

  // Document
  { token: 'DocumentTitle', label: 'Document Title', group: 'Document', type: 'TEXT' },
  { token: 'DocumentNo', label: 'Document Number', group: 'Document', type: 'TEXT' },
  { token: 'DocumentDate', label: 'Document Date', group: 'Document', type: 'DATE' },
  { token: 'QuotationNo', label: 'Quotation Number', group: 'Document', type: 'TEXT', documentTypes: ['QUOTATION'] },
  { token: 'QuotationDate', label: 'Quotation Date', group: 'Document', type: 'DATE', documentTypes: ['QUOTATION'] },
  { token: 'ValidityDays', label: 'Validity (days)', group: 'Document', type: 'NUMBER', documentTypes: ['QUOTATION'] },
  { token: 'SalesOrderNo', label: 'Sale Order Number', group: 'Document', type: 'TEXT', documentTypes: ['SALE_ORDER'] },
  { token: 'OrderDate', label: 'Order Date', group: 'Document', type: 'DATE', documentTypes: ['SALE_ORDER'] },
  { token: 'InvoiceNo', label: 'Invoice Number', group: 'Document', type: 'TEXT', documentTypes: ['INVOICE'] },
  { token: 'InvoiceDate', label: 'Invoice Date', group: 'Document', type: 'DATE', documentTypes: ['INVOICE'] },
  { token: 'DueDate', label: 'Due Date', group: 'Document', type: 'DATE', documentTypes: ['INVOICE'] },
  { token: 'ProposalNo', label: 'Proposal Number', group: 'Document', type: 'TEXT', documentTypes: ['PROPOSAL'] },
  { token: 'OpportunityNo', label: 'Enquiry Number', group: 'Document', type: 'TEXT' },
  { token: 'EnquiryNumber', label: 'Customer Enquiry No.', group: 'Document', type: 'TEXT' },
  { token: 'CustomerPoNumber', label: 'Customer P.O. Number', group: 'Document', type: 'TEXT', documentTypes: ['SALE_ORDER'] },
  { token: 'CustomerReference', label: 'Customer Reference', group: 'Document', type: 'TEXT' },
  { token: 'Salesperson', label: 'Salesperson', group: 'Document', type: 'TEXT' },
  { token: 'PreparedBy', label: 'Prepared By', group: 'Document', type: 'TEXT' },
  { token: 'CheckedBy', label: 'Checked By', group: 'Document', type: 'TEXT' },

  // Commercials
  { token: 'Subtotal', label: 'Subtotal (pre-tax)', group: 'Commercials', type: 'MONEY' },
  { token: 'LineTotalSum', label: 'Line Total Sum (incl. tax)', group: 'Commercials', type: 'MONEY' },
  { token: 'Discount', label: 'Order Discount', group: 'Commercials', type: 'MONEY' },
  { token: 'Freight', label: 'Freight / Shipping', group: 'Commercials', type: 'MONEY' },
  { token: 'FreightTax', label: 'Freight Tax', group: 'Commercials', type: 'MONEY' },
  { token: 'OtherCharges', label: 'Other Charges', group: 'Commercials', type: 'MONEY' },
  { token: 'Tax', label: 'Tax', group: 'Commercials', type: 'MONEY' },
  { token: 'RoundOff', label: 'Round Off', group: 'Commercials', type: 'MONEY' },
  { token: 'GrandTotal', label: 'Grand Total', group: 'Commercials', type: 'MONEY' },
  { token: 'AmountInWords', label: 'Amount in Words', group: 'Commercials', type: 'TEXT' },
  { token: 'Currency', label: 'Currency', group: 'Commercials', type: 'TEXT' },

  // Terms
  { token: 'PaymentTerms', label: 'Payment Terms', group: 'Terms', type: 'TEXT' },
  { token: 'DeliveryTerms', label: 'Delivery Terms', group: 'Terms', type: 'TEXT' },
  { token: 'DeliverySchedule', label: 'Delivery Schedule', group: 'Terms', type: 'TEXT' },
  { token: 'WarrantyTerms', label: 'Warranty', group: 'Terms', type: 'TEXT' },
  /**
   * These three hold whole blocks rather than one value, so they are rarely
   * printed through a placeholder — but they are exactly what a "only show this
   * section when there is something in it" rule needs to test.
   */
  { token: 'SpecialTerms', label: 'Special Terms (block)', group: 'Terms', type: 'TEXT' },
  { token: 'StandardTerms', label: 'Standard Terms (block)', group: 'Terms', type: 'TEXT' },
  { token: 'QueryContacts', label: 'Query Contacts (block)', group: 'Terms', type: 'TEXT' },

  // Bank
  { token: 'BankName', label: 'Bank Name', group: 'Bank', type: 'TEXT' },
  { token: 'BankAccountName', label: 'Account Name', group: 'Bank', type: 'TEXT' },
  { token: 'BankAccountNumber', label: 'Account Number', group: 'Bank', type: 'TEXT' },
  { token: 'BankIfsc', label: 'IFSC', group: 'Bank', type: 'TEXT' },
  { token: 'BankBranch', label: 'Branch', group: 'Bank', type: 'TEXT' },

  /*
   * Payslip (§30).
   *
   * Scoped to PAYSLIP so the quotation and invoice designers do not offer
   * tokens that would never resolve for them — and so the payslip designer
   * does not offer a customer address.
   */
  { token: 'PayslipNumber', label: 'Payslip Number', group: 'Payslip', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'PayPeriod', label: 'Pay Period', group: 'Payslip', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'PayPeriodStart', label: 'Period Start', group: 'Payslip', type: 'DATE', documentTypes: ['PAYSLIP'] },
  { token: 'PayPeriodEnd', label: 'Period End', group: 'Payslip', type: 'DATE', documentTypes: ['PAYSLIP'] },

  { token: 'EmployeeName', label: 'Employee Name', group: 'Employee', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'EmployeeCode', label: 'Employee Code', group: 'Employee', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  /** Several state payslip formats (e.g. Tamil Nadu Form-T) require it printed; blank when the employee record has none. */
  { token: 'EmployeeFatherName', label: "Father's Name", group: 'Employee', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'EmployeeDesignation', label: 'Designation', group: 'Employee', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'EmployeeDepartment', label: 'Department', group: 'Employee', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'EmployeeJoiningDate', label: 'Joining Date', group: 'Employee', type: 'DATE', documentTypes: ['PAYSLIP'] },
  { token: 'EmployeePan', label: 'PAN', group: 'Employee', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'EmployeeUan', label: 'UAN', group: 'Employee', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'EmployeeEsic', label: 'ESI Number', group: 'Employee', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'EmployeeBankName', label: 'Bank Name', group: 'Employee', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  /** Masked to the last four digits — a payslip is not a place to print an account number in full. */
  { token: 'EmployeeBankAccount', label: 'Bank Account (masked)', group: 'Employee', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'EmployeeBankIfsc', label: 'Bank IFSC', group: 'Employee', type: 'TEXT', documentTypes: ['PAYSLIP'] },

  { token: 'PayrollDays', label: 'Salary Days', group: 'Attendance', type: 'NUMBER', documentTypes: ['PAYSLIP'] },
  { token: 'PayableDays', label: 'Paid Days', group: 'Attendance', type: 'NUMBER', documentTypes: ['PAYSLIP'] },
  { token: 'WeekOffDays', label: 'Week Off', group: 'Attendance', type: 'NUMBER', documentTypes: ['PAYSLIP'] },
  { token: 'FhNhDays', label: 'FH / NH', group: 'Attendance', type: 'NUMBER', documentTypes: ['PAYSLIP'] },
  { token: 'LopDays', label: 'LOP', group: 'Attendance', type: 'NUMBER', documentTypes: ['PAYSLIP'] },
  { token: 'PaidLeaveDays', label: 'Paid Leave Days', group: 'Attendance', type: 'NUMBER', documentTypes: ['PAYSLIP'] },
  { token: 'OvertimeHours', label: 'Overtime Hours', group: 'Attendance', type: 'TEXT', documentTypes: ['PAYSLIP'] },

  { token: 'GrossEarnings', label: 'Gross Earnings', group: 'Pay', type: 'MONEY', documentTypes: ['PAYSLIP'] },
  { token: 'TotalDeductions', label: 'Total Deductions', group: 'Pay', type: 'MONEY', documentTypes: ['PAYSLIP'] },
  { token: 'EmployerContributions', label: 'Employer Contributions', group: 'Pay', type: 'MONEY', documentTypes: ['PAYSLIP'] },
  { token: 'NetPay', label: 'Net Pay', group: 'Pay', type: 'MONEY', documentTypes: ['PAYSLIP'] },
  { token: 'NetPayInWords', label: 'Net Pay in Words', group: 'Pay', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'PfWages', label: 'PF Wages', group: 'Pay', type: 'MONEY', documentTypes: ['PAYSLIP'] },
  { token: 'EsiWages', label: 'ESI Wages', group: 'Pay', type: 'MONEY', documentTypes: ['PAYSLIP'] },
];

/** Columns available inside PRODUCT_TABLE — resolved once per line, not per document. */
export const TEMPLATE_LINE_FIELD_LIBRARY: TemplateFieldMeta[] = [
  { token: 'SlNo', label: 'Sl. No.', group: 'Line', type: 'NUMBER' },
  { token: 'ProductCode', label: 'Product Code', group: 'Line', type: 'TEXT' },
  { token: 'ProductName', label: 'Product Name', group: 'Line', type: 'TEXT' },
  { token: 'Description', label: 'Description', group: 'Line', type: 'TEXT' },
  { token: 'MpnNo', label: 'MPN No.', group: 'Line', type: 'TEXT' },
  { token: 'HsnCode', label: 'HSN Code', group: 'Line', type: 'TEXT' },
  { token: 'Uom', label: 'UOM', group: 'Line', type: 'TEXT' },
  { token: 'Quantity', label: 'Quantity', group: 'Line', type: 'NUMBER' },
  { token: 'UnitPrice', label: 'Unit Price', group: 'Line', type: 'MONEY' },
  { token: 'LineDiscount', label: 'Discount', group: 'Line', type: 'MONEY' },
  { token: 'LineTaxPercent', label: 'Tax %', group: 'Line', type: 'NUMBER' },
  { token: 'LineTaxAmount', label: 'Tax Amount', group: 'Line', type: 'MONEY' },
  { token: 'TaxableAmount', label: 'Taxable Amount', group: 'Line', type: 'MONEY' },
  { token: 'LineTotal', label: 'Line Total', group: 'Line', type: 'MONEY' },

  /* Payslip lines — one row per salary component. */
  { token: 'ComponentCode', label: 'Component Code', group: 'Payslip Line', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'ComponentName', label: 'Component', group: 'Payslip Line', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'ComponentKind', label: 'Earning / Deduction', group: 'Payslip Line', type: 'TEXT', documentTypes: ['PAYSLIP'] },
  { token: 'ComponentFullAmount', label: 'Full Amount', group: 'Payslip Line', type: 'MONEY', documentTypes: ['PAYSLIP'] },
  { token: 'ComponentAmount', label: 'Amount', group: 'Payslip Line', type: 'MONEY', documentTypes: ['PAYSLIP'] },
  /** "12% of PF wages 15,000.00, capped at the ceiling" — the rule, printed. */
  { token: 'ComponentNote', label: 'How it was worked out', group: 'Payslip Line', type: 'TEXT', documentTypes: ['PAYSLIP'] },
];

// ---------------------------------------------------------------------------
// Conditions — §18
// ---------------------------------------------------------------------------

export const TEMPLATE_CONDITION_OPERATORS = ['EXISTS', 'NOT_EXISTS', 'EQ', 'NE', 'GT', 'LT', 'IS_TRUE', 'IS_FALSE'] as const;
export type TemplateConditionOperator = (typeof TEMPLATE_CONDITION_OPERATORS)[number];

export const TEMPLATE_CONDITION_OPERATOR_LABELS: Record<TemplateConditionOperator, string> = {
  EXISTS: 'has a value',
  NOT_EXISTS: 'is empty',
  EQ: 'equals',
  NE: 'does not equal',
  GT: 'is greater than',
  LT: 'is less than',
  IS_TRUE: 'is yes',
  IS_FALSE: 'is no',
};

/** Operators that need the user to supply a comparison value. */
export const TEMPLATE_CONDITION_OPERATORS_WITH_VALUE: TemplateConditionOperator[] = ['EQ', 'NE', 'GT', 'LT'];

export interface TemplateCondition {
  /** A token from TEMPLATE_FIELD_LIBRARY (or TEMPLATE_LINE_FIELD_LIBRARY for a column). */
  field: string;
  operator: TemplateConditionOperator;
  value?: string | number | null;
}

// ---------------------------------------------------------------------------
// The definition itself — what a template version stores
// ---------------------------------------------------------------------------

export interface TemplateFieldRef {
  token: string;
  /** Overrides the library label on the printed page; blank uses the library's own. */
  label?: string;
  visibleWhen?: TemplateCondition | null;
}

export interface TemplateTableColumn {
  token: string;
  label?: string;
  /** Percentage of the table width. Columns are normalised at render time. */
  width?: number;
  align?: TemplateAlignment;
  visibleWhen?: TemplateCondition | null;
}

export interface TemplateSection {
  /** Stable id so reordering never loses a section's own settings. */
  id: string;
  kind: TemplateSectionKind;
  title: string;
  enabled: boolean;
  align: TemplateAlignment;
  /** Millimetres of space below the section. */
  spacing: number;
  visibleWhen?: TemplateCondition | null;
  fields?: TemplateFieldRef[];
  columns?: TemplateTableColumn[];
  /** CUSTOM_TEXT / INTRO_NOTE / FOOTER_NOTE body, placeholders allowed. */
  body?: string;
}

export interface TemplateDefinition {
  page: {
    size: TemplatePageSize;
    orientation: TemplateOrientation;
    margins: { top: number; right: number; bottom: number; left: number };
  };
  branding: {
    showLogo: boolean;
    logoUrl?: string | null;
    watermarkText?: string | null;
    watermarkOpacity: number;
  };
  header: { enabled: boolean; repeatOnEveryPage: boolean; body?: string };
  footer: { enabled: boolean; repeatOnEveryPage: boolean; body?: string; showPageNumbers: boolean };
  styles: {
    fontFamily: string;
    baseFontSize: number;
    accentColor: string;
    tableBorders: boolean;
    zebraRows: boolean;
  };
  sections: TemplateSection[];
}

export const TEMPLATE_FONT_FAMILIES = ['Inter', 'Roboto', 'Lato', 'Open Sans', 'Source Serif 4', 'Georgia', 'Arial'] as const;

/** Page dimensions in millimetres, portrait. Used by the designer's preview canvas. */
export const TEMPLATE_PAGE_DIMENSIONS: Record<TemplatePageSize, { width: number; height: number }> = {
  A4: { width: 210, height: 297 },
  LETTER: { width: 216, height: 279 },
  LEGAL: { width: 216, height: 356 },
};
