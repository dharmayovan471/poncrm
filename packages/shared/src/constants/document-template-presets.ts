import {
  TEMPLATE_SECTION_LIBRARY,
  type TemplateCondition,
  type TemplateDefinition,
  type TemplateDocumentType,
  type TemplateSection,
  type TemplateSectionKind,
} from './document-template';

/**
 * Starting points for a new template (spec §14/§19).
 *
 * A user creating their first Quotation template should land on something that
 * already prints correctly, then rearrange it — not on a blank page. These
 * presets mirror the layouts the built-in print views already produce.
 */

let seq = 0;
/** Deterministic within one definition, unique across it — enough for a JSON key. */
const sid = (kind: TemplateSectionKind) => `${kind.toLowerCase()}-${++seq}`;

/**
 * Sections whose content is self-evident on the page print no heading — a real
 * quotation does not carry the words 'PRODUCT TABLE' above its items.
 */
const UNTITLED: TemplateSectionKind[] = [
  'COMPANY_HEADER', 'DOCUMENT_META', 'PRODUCT_TABLE', 'COMMERCIAL_SUMMARY',
  'AMOUNT_IN_WORDS', 'SIGNATURE', 'INTRO_NOTE', 'FOOTER_NOTE',
];

function section(kind: TemplateSectionKind, overrides: Partial<TemplateSection> = {}): TemplateSection {
  const meta = TEMPLATE_SECTION_LIBRARY.find((s) => s.kind === kind);
  const defaultTitle = UNTITLED.includes(kind) ? '' : (meta?.label ?? kind);
  return {
    id: sid(kind),
    kind,
    title: overrides.title ?? defaultTitle,
    enabled: true,
    align: 'LEFT',
    spacing: 4,
    visibleWhen: null,
    ...overrides,
  };
}

const money = (token: string, label?: string) => ({ token, label });

/** "Show this only when there is something to show" — the commonest rule, per §18. */
const whenPresent = (field: string): TemplateCondition => ({ field, operator: 'EXISTS' });
const whenPositive = (field: string): TemplateCondition => ({ field, operator: 'GT', value: 0 });

function baseDefinition(): Omit<TemplateDefinition, 'sections'> {
  return {
    page: { size: 'A4', orientation: 'PORTRAIT', margins: { top: 12, right: 10, bottom: 14, left: 10 } },
    branding: { showLogo: true, logoUrl: null, watermarkText: null, watermarkOpacity: 0.08 },
    header: { enabled: true, repeatOnEveryPage: false, body: '' },
    footer: { enabled: true, repeatOnEveryPage: true, body: '{{DocumentNo}} · {{CompanyName}}', showPageNumbers: true },
    styles: { fontFamily: 'Inter', baseFontSize: 10, accentColor: '#b91c1c', tableBorders: true, zebraRows: false },
  };
}

const STANDARD_PRODUCT_COLUMNS = [
  { token: 'SlNo', label: 'Sl. No.', width: 6, align: 'CENTER' as const },
  { token: 'Description', label: 'Description', width: 40 },
  { token: 'MpnNo', label: 'MPN No.', width: 14 },
  { token: 'Quantity', label: 'Quantity', width: 10, align: 'RIGHT' as const },
  { token: 'UnitPrice', label: 'Unit Price', width: 14, align: 'RIGHT' as const },
  { token: 'TaxableAmount', label: 'Taxable Amount', width: 16, align: 'RIGHT' as const },
];

const SUMMARY_FIELDS = [
  money('Subtotal', 'Sub Total'),
  { ...money('Discount', 'Discount'), visibleWhen: whenPositive('Discount') },
  { ...money('Freight', 'Freight Charges'), visibleWhen: whenPositive('Freight') },
  { ...money('FreightTax', 'Tax on Freight'), visibleWhen: whenPositive('FreightTax') },
  { ...money('OtherCharges', 'Other Charges'), visibleWhen: whenPositive('OtherCharges') },
  money('Tax', 'GST'),
  { ...money('RoundOff', 'Round Off'), visibleWhen: whenPresent('RoundOff') },
  money('GrandTotal', 'Grand Total'),
];

function quotationPreset(): TemplateDefinition {
  seq = 0;
  return {
    ...baseDefinition(),
    sections: [
      section('COMPANY_HEADER', {
        fields: [
          { token: 'CompanyName' }, { token: 'CompanyAddress' }, { token: 'CompanyPhone' },
          { token: 'CompanyEmail' }, { token: 'CompanyGstin' },
        ],
      }),
      section('DOCUMENT_META', {
        align: 'RIGHT',
        fields: [
          { token: 'DocumentTitle' }, { token: 'EnquiryNumber', label: 'Enquiry No' },
          { token: 'QuotationNo', label: 'Quotation No' }, { token: 'QuotationDate', label: 'Date' },
          { token: 'ValidityDays', label: 'Validity' },
        ],
      }),
      section('CUSTOMER_INFO', {
        title: 'To',
        fields: [{ token: 'CustomerName' }, { token: 'CustomerAddress' }, { token: 'ContactPerson' },
          { token: 'DivisionName', visibleWhen: whenPresent('DivisionName') }],
      }),
      section('INTRO_NOTE', { title: '', body: 'Dear Sir/Madam,\nMany thanks for your enquiry. We are pleased to offer our best quotation for the supply of the items below.' }),
      section('PRODUCT_TABLE', { columns: STANDARD_PRODUCT_COLUMNS, spacing: 3 }),
      section('COMMERCIAL_SUMMARY', { align: 'RIGHT', fields: SUMMARY_FIELDS }),
      section('AMOUNT_IN_WORDS'),
      section('SPECIAL_TERMS', { visibleWhen: whenPresent('SpecialTerms') }),
      section('STANDARD_TERMS', { visibleWhen: whenPresent('StandardTerms') }),
      section('QUERY_CONTACTS', { visibleWhen: whenPresent('QueryContacts') }),
      section('FOOTER_NOTE', { title: '', align: 'CENTER', body: 'THANK YOU FOR YOUR BUSINESS SUPPORT' }),
      section('SIGNATURE', { fields: [{ token: 'PreparedBy', label: 'Prepared By' }, { token: 'CheckedBy', label: 'Checked By' }] }),
    ],
  };
}

function saleOrderPreset(): TemplateDefinition {
  seq = 0;
  return {
    ...baseDefinition(),
    sections: [
      section('COMPANY_HEADER', {
        fields: [{ token: 'CompanyName' }, { token: 'CompanyAddress' }, { token: 'CompanyPhone' }, { token: 'CompanyGstin' }],
      }),
      section('DOCUMENT_META', {
        align: 'RIGHT',
        fields: [{ token: 'DocumentTitle' }, { token: 'SalesOrderNo', label: 'Order No' }, { token: 'OrderDate', label: 'Order Date' }],
      }),
      section('SHIPPING_ADDRESS', {
        title: 'Ship To',
        fields: [
          { token: 'ShipToName' },
          { token: 'ShipToAddress', visibleWhen: whenPresent('ShipToAddress') },
          { token: 'ShipToGstin', visibleWhen: whenPresent('ShipToGstin') },
          { token: 'ShipToContact', visibleWhen: whenPresent('ShipToContact') },
        ],
      }),
      section('BILLING_ADDRESS', {
        title: 'Bill To',
        fields: [
          { token: 'BillToName' },
          { token: 'BillToAddress', visibleWhen: whenPresent('BillToAddress') },
          { token: 'BillToGstin', visibleWhen: whenPresent('BillToGstin') },
          { token: 'BillToContact', visibleWhen: whenPresent('BillToContact') },
        ],
      }),
      section('DELIVERY_TERMS', {
        title: 'Terms & Conditions',
        // Guarded individually: an order with no P.O. reference should print no
        // "P.O. No & Date" row at all, rather than a label against a blank.
        fields: [
          { token: 'EnquiryNumber', label: 'Enq No & Date', visibleWhen: whenPresent('EnquiryNumber') },
          { token: 'CustomerPoNumber', label: 'P.O. No & Date', visibleWhen: whenPresent('CustomerPoNumber') },
          { token: 'DeliveryTerms', label: 'Delivery Term', visibleWhen: whenPresent('DeliveryTerms') },
          { token: 'DeliverySchedule', label: 'P.O. Sch. Date', visibleWhen: whenPresent('DeliverySchedule') },
          { token: 'WarrantyTerms', label: 'Warranty', visibleWhen: whenPresent('WarrantyTerms') },
        ],
      }),
      section('PRODUCT_TABLE', { title: 'Scope of Supply', columns: STANDARD_PRODUCT_COLUMNS, spacing: 3 }),
      section('COMMERCIAL_SUMMARY', { align: 'RIGHT', fields: SUMMARY_FIELDS }),
      section('AMOUNT_IN_WORDS'),
      section('SIGNATURE', { fields: [{ token: 'PreparedBy', label: 'Drafted By' }, { token: 'CheckedBy', label: 'Checked By' }] }),
    ],
  };
}

function invoicePreset(): TemplateDefinition {
  seq = 0;
  return {
    ...baseDefinition(),
    sections: [
      section('COMPANY_HEADER', {
        fields: [{ token: 'CompanyName' }, { token: 'CompanyAddress' }, { token: 'CompanyPhone' }, { token: 'CompanyGstin' }],
      }),
      section('DOCUMENT_META', {
        align: 'RIGHT',
        fields: [{ token: 'DocumentTitle' }, { token: 'InvoiceNo', label: 'Invoice No' },
          { token: 'InvoiceDate', label: 'Invoice Date' }, { token: 'DueDate', label: 'Due Date' }],
      }),
      section('BILLING_ADDRESS', { title: 'Bill To', fields: [{ token: 'BillToName' }, { token: 'BillToAddress' }, { token: 'BillToGstin', visibleWhen: whenPresent('BillToGstin') }, { token: 'BillToContact', visibleWhen: whenPresent('BillToContact') }] }),
      section('SHIPPING_ADDRESS', { title: 'Ship To', visibleWhen: whenPresent('ShipToName'), fields: [{ token: 'ShipToName' }, { token: 'ShipToAddress' }, { token: 'ShipToGstin', visibleWhen: whenPresent('ShipToGstin') }, { token: 'ShipToContact', visibleWhen: whenPresent('ShipToContact') }] }),
      section('PRODUCT_TABLE', {
        columns: [
          { token: 'SlNo', label: '#', width: 5, align: 'CENTER' },
          { token: 'Description', label: 'Description', width: 37 },
          { token: 'HsnCode', label: 'HSN', width: 10 },
          { token: 'Quantity', label: 'Qty', width: 9, align: 'RIGHT' },
          { token: 'UnitPrice', label: 'Rate', width: 12, align: 'RIGHT' },
          { token: 'LineTaxPercent', label: 'Tax %', width: 8, align: 'RIGHT', visibleWhen: whenPositive('LineTaxPercent') },
          { token: 'LineTotal', label: 'Amount', width: 14, align: 'RIGHT' },
        ],
        spacing: 3,
      }),
      section('COMMERCIAL_SUMMARY', { align: 'RIGHT', fields: SUMMARY_FIELDS }),
      section('AMOUNT_IN_WORDS'),
      section('TAX_INFORMATION', { visibleWhen: whenPresent('CompanyGstin') }),
      section('BANK_DETAILS', {
        visibleWhen: whenPresent('BankAccountNumber'),
        fields: [{ token: 'BankAccountName' }, { token: 'BankName' }, { token: 'BankAccountNumber' }, { token: 'BankIfsc' }, { token: 'BankBranch' }],
      }),
      section('PAYMENT_TERMS'),
      section('SIGNATURE', { align: 'RIGHT', fields: [{ token: 'PreparedBy', label: 'Authorised Signatory' }] }),
    ],
  };
}

function proposalPreset(): TemplateDefinition {
  seq = 0;
  return {
    ...baseDefinition(),
    sections: [
      section('COMPANY_HEADER', { fields: [{ token: 'CompanyName' }, { token: 'CompanyAddress' }, { token: 'CompanyEmail' }] }),
      section('DOCUMENT_META', {
        align: 'RIGHT',
        fields: [{ token: 'DocumentTitle' }, { token: 'ProposalNo', label: 'Proposal No' }, { token: 'DocumentDate', label: 'Date' }],
      }),
      section('CUSTOMER_INFO', { title: 'Prepared For', fields: [{ token: 'CustomerName' }, { token: 'CustomerAddress' }, { token: 'ContactPerson', visibleWhen: whenPresent('ContactPerson') }] }),
      section('INTRO_NOTE', { title: '', body: 'Thank you for the opportunity to propose the following scope of supply.' }),
      section('PRODUCT_TABLE', { title: 'Proposed Scope', columns: STANDARD_PRODUCT_COLUMNS, spacing: 3 }),
      section('COMMERCIAL_SUMMARY', { align: 'RIGHT', fields: SUMMARY_FIELDS }),
      section('STANDARD_TERMS', { visibleWhen: whenPresent('StandardTerms') }),
      section('SIGNATURE', { fields: [{ token: 'PreparedBy', label: 'Prepared By' }] }),
    ],
  };
}

/**
 * The payslip a tenant starts from (§30).
 *
 * Built out of the same sections every other document uses — a company header,
 * a meta block, a table, a summary — because a payslip is not special enough to
 * justify a second layout engine. The component table carries the calculation
 * note, so the printed payslip explains its own figures rather than presenting
 * them bare.
 */
function payslipPreset(): TemplateDefinition {
  seq = 0;
  return {
    ...baseDefinition(),
    sections: [
      section('COMPANY_HEADER', {
        fields: [{ token: 'CompanyName' }, { token: 'CompanyAddress' }, { token: 'CompanyPhone' }],
      }),
      // Blank by default — most tenants print a plain payslip. A tenant under
      // a specific Shops & Establishments form (Tamil Nadu Form-T and
      // similar) fills this in once; it is free text because the applicable
      // rule differs by state and changes over time, so it is not something
      // to hard-code into every tenant's layout.
      section('CUSTOM_TEXT', { align: 'CENTER', body: '' }),
      section('DOCUMENT_META', {
        align: 'RIGHT',
        fields: [
          { token: 'DocumentTitle' },
          { token: 'PayslipNumber', label: 'Payslip No' },
          { token: 'PayPeriod', label: 'Pay Period' },
        ],
      }),
      section('BILLING_ADDRESS', {
        title: 'Employee',
        fields: [
          { token: 'EmployeeName', label: 'Name' },
          { token: 'EmployeeCode', label: 'Employee No' },
          { token: 'EmployeeFatherName', label: "Father's Name", visibleWhen: whenPresent('EmployeeFatherName') },
          { token: 'EmployeeDesignation', label: 'Designation', visibleWhen: whenPresent('EmployeeDesignation') },
          { token: 'EmployeeDepartment', label: 'Department', visibleWhen: whenPresent('EmployeeDepartment') },
          { token: 'EmployeeJoiningDate', label: 'Date of Joining', visibleWhen: whenPresent('EmployeeJoiningDate') },
          { token: 'EmployeePan', label: 'PAN', visibleWhen: whenPresent('EmployeePan') },
          { token: 'EmployeeUan', label: 'UAN', visibleWhen: whenPresent('EmployeeUan') },
          { token: 'EmployeeEsic', label: 'ESI No', visibleWhen: whenPresent('EmployeeEsic') },
          { token: 'EmployeeBankName', label: 'Bank Name', visibleWhen: whenPresent('EmployeeBankName') },
          // Masked to the last four digits by the context builder — a payslip
          // gets printed, emailed and filed, and a full account number on it is
          // a liability nobody asked for.
          { token: 'EmployeeBankAccount', label: 'Bank A/C', visibleWhen: whenPresent('EmployeeBankAccount') },
          { token: 'EmployeeBankIfsc', label: 'IFSC', visibleWhen: whenPresent('EmployeeBankIfsc') },
        ],
      }),
      section('SHIPPING_ADDRESS', {
        title: 'Attendance',
        fields: [
          { token: 'PayrollDays', label: 'Salary Days' },
          { token: 'PayableDays', label: 'Paid Days' },
          { token: 'WeekOffDays', label: 'Week Off', visibleWhen: whenPositive('WeekOffDays') },
          { token: 'FhNhDays', label: 'FH / NH', visibleWhen: whenPositive('FhNhDays') },
          { token: 'LopDays', label: 'LOP', visibleWhen: whenPositive('LopDays') },
          { token: 'PaidLeaveDays', label: 'Paid Leave', visibleWhen: whenPositive('PaidLeaveDays') },
          { token: 'OvertimeHours', label: 'Overtime', visibleWhen: whenPresent('OvertimeHours') },
        ],
      }),
      section('PRODUCT_TABLE', {
        title: 'Pay Elements',
        columns: [
          { token: 'ComponentName', label: 'Pay Element', width: 26 },
          { token: 'ComponentKind', label: 'Type', width: 12 },
          // "Actual" (the structure's figure before any loss-of-pay) beside
          // "Earnings" (what is actually paid) — the two only differ in a
          // month with LOP, but the sample statutory format always prints
          // both columns, so this does too rather than hiding one.
          { token: 'ComponentFullAmount', label: 'Actual', width: 14, align: 'RIGHT' },
          { token: 'ComponentAmount', label: 'Earnings', width: 14, align: 'RIGHT' },
          { token: 'ComponentNote', label: 'How it was worked out', width: 20 },
        ],
        spacing: 3,
      }),
      section('COMMERCIAL_SUMMARY', {
        align: 'RIGHT',
        fields: [
          money('GrossEarnings', 'Gross Earnings'),
          money('TotalDeductions', 'Total Deductions'),
          money('NetPay', 'Net Pay'),
        ],
      }),
      section('AMOUNT_IN_WORDS', { fields: [{ token: 'NetPayInWords' }] }),
      section('FOOTER_NOTE', {
        title: '',
        body: 'This is a computer-generated payslip and does not require a signature.',
      }),
    ],
  };
}

/** The layout a brand-new template of each type starts from. */
export function defaultTemplateDefinition(documentType: TemplateDocumentType): TemplateDefinition {
  switch (documentType) {
    case 'QUOTATION': return quotationPreset();
    case 'SALE_ORDER': return saleOrderPreset();
    case 'INVOICE': return invoicePreset();
    case 'PROPOSAL': return proposalPreset();
    case 'PAYSLIP': return payslipPreset();
  }
}
