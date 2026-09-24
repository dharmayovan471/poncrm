import { amountInWords, type TemplateContext, type TemplateDocumentType } from '@pon/shared';
import { NotFoundError } from '@/lib/http';
import type { TemplateRenderContext } from './template-render.service';
import { getSalesQuotationById } from './sales-quotation.service';
import { getSaleOrderById } from './sale-order.service';
import { getInvoiceById as getSalesInvoiceById } from './sales-invoice.service';
import { getPayslipForPrint } from './payroll-run.service';
import { getCompanyHeader } from './company-header.service';

/**
 * Builds the flat token bag a template renders against (spec §17/§22).
 *
 * One shape for every document type, so a section such as "Commercial Summary"
 * works unchanged on a quotation, an order or an invoice. Tokens a given
 * document has no value for are simply absent, which is what lets `EXISTS`
 * conditions do their job.
 */

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Figures print with the ₹ symbol and Indian grouping, to two decimals — never raw `19450.0000`. */
const money = (v: unknown): string =>
  `₹ ${num(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const qty = (v: unknown): string => {
  const n = num(v);
  return Number.isInteger(n) ? String(n) : n.toLocaleString('en-IN', { maximumFractionDigits: 4 });
};

/** A blended rate, e.g. "18" — for a label like "GST {{TaxPercent}}%" via `renderTemplateText`. */
const pct = (v: unknown): string => {
  const n = num(v);
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
};

const date = (v: unknown): string => {
  if (!v) return '';
  const d = new Date(v as string);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

/**
 * An account number shown as its last four digits.
 *
 * A payslip is handed around — printed, emailed, filed — and a full account
 * number on it is a liability nobody asked for.
 */
function maskAccount(account: string | null | undefined): string {
  if (!account) return '';
  return account.length <= 4 ? account : `${'X'.repeat(Math.max(0, account.length - 4))}${account.slice(-4)}`;
}

type AddressLike = {
  addressLine1?: string | null; addressLine2?: string | null;
  city?: string | null; state?: string | null; country?: string | null; postalCode?: string | null;
};

function joinAddress(a: AddressLike | null | undefined): string {
  if (!a) return '';
  return [a.addressLine1, a.addressLine2, a.city, a.state, a.country, a.postalCode].filter(Boolean).join(', ');
}

type PartyBlock = {
  name?: string | null; address?: string | null; gstNumber?: string | null;
  pocName?: string | null; contactNumber?: string | null; email?: string | null;
} | null;

/** Tokens shared by every document type. */
function companyFields(company: Record<string, unknown> | null): TemplateContext {
  if (!company) return {};
  return {
    CompanyName: (company.companyName as string) ?? '',
    CompanyLegalName: (company.legalName as string) ?? '',
    CompanyTagline: (company.tagline as string) ?? '',
    CompanyAddress: joinAddress(company as AddressLike),
    CompanyPhone: (company.mobile as string) ?? (company.landline as string) ?? '',
    CompanyLandline: (company.landline as string) ?? '',
    CompanyEmail: (company.email as string) ?? '',
    CompanyGstin: (company.taxGstNumber as string) ?? '',
    CompanyPan: (company.panNumber as string) ?? '',
    CompanyHsnCode: (company.hsnCode as string) ?? '',
    CompanyGemSellerId: (company.gemSellerId as string) ?? '',
    CompanyWebsite: (company.tagline as string) ?? '',
    CompanyLogoUrl: (company.logoUrl as string) ?? '',
  };
}

function customerFields(customer: Record<string, unknown> | null, contact: Record<string, unknown> | null): TemplateContext {
  return {
    CustomerName: (customer?.customerName as string) ?? '',
    CustomerAddress: joinAddress(customer as AddressLike),
    CustomerGstin: (customer?.gstNumber as string) ?? '',
    CustomerPhone: (customer?.mobile as string) ?? '',
    CustomerEmail: (customer?.email as string) ?? '',
    ContactPerson: (contact?.contactName as string) ?? '',
  };
}

function partyFields(prefix: 'BillTo' | 'ShipTo', party: PartyBlock, fallbackName: string, fallbackAddress: string): TemplateContext {
  return {
    [`${prefix}Name`]: party?.name || fallbackName,
    [`${prefix}Address`]: party?.address || fallbackAddress,
    [`${prefix}Gstin`]: party?.gstNumber ?? '',
    [`${prefix}Contact`]: [party?.pocName, party?.contactNumber, party?.email].filter(Boolean).join(' · '),
  };
}

/**
 * `doc.subtotal` on the row is **tax-inclusive** (see sales-calc.service), so
 * printing it as "Sub Total" beside a separate "Tax" line double-counts the
 * tax — it showed 46,846.00 where the quotation's own sheet says 39,700.00.
 * The pre-tax figure is not stored, so it is summed from the lines, exactly as
 * the built-in print view does.
 */
function totalsFields(doc: Record<string, unknown>, items: Record<string, unknown>[]): TemplateContext {
  const grand = num(doc.grandTotal);
  const taxableSubtotal = items.reduce(
    (sum, item) => sum + (num(item.quantity) * num(item.unitRate) - num(item.discountAmount)),
    0,
  );
  return {
    Subtotal: money(taxableSubtotal),
    /** Kept available for templates that genuinely want the tax-inclusive line total. */
    LineTotalSum: money(doc.subtotal),
    Discount: money(doc.orderDiscountAmount ?? doc.discountAmount),
    Freight: money(doc.shippingCharge),
    FreightTax: money(doc.freightTaxAmount),
    OtherCharges: money(doc.otherCharges),
    Tax: money(doc.taxAmount),
    /** The blended rate implied by tax ÷ taxable subtotal — for a label like "GST {{TaxPercent}}%", since a document rarely mixes GST rates across its lines. */
    TaxPercent: taxableSubtotal > 0 ? pct((num(doc.taxAmount) / taxableSubtotal) * 100) : '',
    RoundOff: money(doc.roundOff),
    GrandTotal: money(grand),
    AmountInWords: amountInWords(grand),
    Currency: (doc.currencyCode as string) ?? 'INR',
  };
}

function lineFields(item: Record<string, unknown>, index: number): TemplateContext {
  const quantity = num(item.quantity);
  const rate = num(item.unitRate);
  const discount = num(item.discountAmount);
  const taxable = quantity * rate - discount;
  return {
    SlNo: index + 1,
    ProductCode: (item.sku as string) ?? '',
    ProductName: (item.productName as string) ?? '',
    Description: (item.description as string) || (item.productName as string) || '',
    MpnNo: (item.mpnNumber as string) ?? '',
    HsnCode: (item.hsnCode as string) ?? '',
    Uom: (item.uomName as string) ?? '',
    Quantity: qty(quantity),
    UnitPrice: money(rate),
    LineDiscount: money(discount),
    LineTaxPercent: num(item.taxPercent),
    LineTaxAmount: money(item.taxAmount),
    TaxableAmount: money(taxable),
    LineTotal: money(item.lineTotal),
  };
}

/** Terms arrive as `{label, value}` on quotations and as plain strings elsewhere. */
function normaliseSpecialTerms(raw: unknown): Array<{ label: string; value: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((t) => {
      if (typeof t === 'string') return { label: t, value: '' };
      const r = t as { label?: unknown; value?: unknown };
      return { label: String(r.label ?? ''), value: String(r.value ?? '') };
    })
    .filter((t) => t.label || t.value);
}

function normaliseContacts(raw: unknown): Array<{ name: string; phone?: string | null; email?: string | null }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((c) => {
      if (typeof c === 'string') return { name: c };
      const r = c as { name?: unknown; phone?: unknown; mobile?: unknown; email?: unknown };
      return { name: String(r.name ?? ''), phone: (r.phone ?? r.mobile) as string | null, email: r.email as string | null };
    })
    .filter((c) => c.name);
}

export async function buildTemplateContext(
  tenantId: string,
  documentType: TemplateDocumentType,
  documentId: string,
): Promise<TemplateRenderContext> {
  switch (documentType) {
    case 'QUOTATION': {
      const q = (await getSalesQuotationById(tenantId, documentId)) as unknown as Record<string, unknown>;
      const customer = q.customer as Record<string, unknown> | null;
      const items = (q.items as Record<string, unknown>[]) ?? [];
      const customerAddress = joinAddress(customer as AddressLike);
      return {
        fields: {
          ...companyFields(q.company as Record<string, unknown> | null),
          ...customerFields(customer, q.contact as Record<string, unknown> | null),
          ...partyFields('BillTo', null, (customer?.customerName as string) ?? '', customerAddress),
          ...partyFields('ShipTo', null, (customer?.customerName as string) ?? '', customerAddress),
          ...totalsFields(q, items),
          DocumentTitle: (q.documentTitle as string) || 'QUOTATION',
          DocumentNo: (q.quotationNumber as string) ?? '',
          DocumentDate: date(q.quotationDate),
          QuotationNo: (q.quotationNumber as string) ?? '',
          QuotationDate: date(q.quotationDate),
          ValidityDays: q.validityDays ? `${num(q.validityDays)} days` : '',
          EnquiryNumber: (q.enquiryNumber as string) ?? '',
          CustomerReference: (q.customerReference as string) ?? '',
          CheckedBy: (q.checkedBy as string) ?? '',
          // Block-valued tokens exist purely so EXISTS conditions can test them.
          SpecialTerms: Array.isArray(q.specialTerms) && q.specialTerms.length ? 'yes' : '',
          StandardTerms: Array.isArray(q.standardTerms) && q.standardTerms.length ? 'yes' : '',
          QueryContacts: Array.isArray(q.queryContacts) && q.queryContacts.length ? 'yes' : '',
        },
        lines: items.map(lineFields),
        specialTerms: normaliseSpecialTerms(q.specialTerms),
        standardTerms: Array.isArray(q.standardTerms) ? (q.standardTerms as string[]) : [],
        queryContacts: normaliseContacts(q.queryContacts),
      };
    }

    case 'SALE_ORDER': {
      const o = (await getSaleOrderById(tenantId, documentId)) as unknown as Record<string, unknown>;
      const customer = o.customer as Record<string, unknown> | null;
      const items = (o.items as Record<string, unknown>[]) ?? [];
      const customerAddress = joinAddress(customer as AddressLike);
      const fallbackName = (customer?.customerName as string) ?? '';
      return {
        fields: {
          ...companyFields(o.company as Record<string, unknown> | null),
          ...customerFields(customer, o.contact as Record<string, unknown> | null),
          ...partyFields('BillTo', o.billToParty as PartyBlock, fallbackName, (o.billingAddress as string) || customerAddress),
          ...partyFields('ShipTo', o.shipToParty as PartyBlock, fallbackName, (o.shippingAddress as string) || customerAddress),
          ...totalsFields(o, items),
          DocumentTitle: 'SALE ORDER',
          DocumentNo: (o.orderNumber as string) ?? '',
          DocumentDate: date(o.orderDate),
          SalesOrderNo: (o.orderNumber as string) ?? '',
          OrderDate: date(o.orderDate),
          CustomerPoNumber: (o.customerPoNumber as string) ?? '',
          EnquiryNumber: (o.enquiryNumber as string) ?? '',
          DeliveryTerms: (o.deliveryTerm as string) ?? '',
          DeliverySchedule: (o.poScheduleDate as string) ?? '',
          WarrantyTerms: (o.warrantyTerms as string) ?? '',
          CheckedBy: (o.checkedBy as string) ?? '',
        },
        lines: items.map(lineFields),
        specialTerms: [],
        standardTerms: [],
        queryContacts: [],
      };
    }

    case 'INVOICE': {
      const inv = (await getSalesInvoiceById(tenantId, documentId)) as unknown as Record<string, unknown>;
      const customer = inv.customer as Record<string, unknown> | null;
      const items = ((inv.items ?? inv.lines) as Record<string, unknown>[]) ?? [];
      const customerAddress = joinAddress(customer as AddressLike);
      const fallbackName = (customer?.customerName as string) ?? '';
      return {
        fields: {
          ...companyFields(inv.company as Record<string, unknown> | null),
          ...customerFields(customer, null),
          ...partyFields('BillTo', null, fallbackName, (inv.billingAddress as string) || customerAddress),
          ...partyFields('ShipTo', null, fallbackName, (inv.shippingAddress as string) || customerAddress),
          ...totalsFields(inv, items),
          DocumentTitle: 'TAX INVOICE',
          DocumentNo: (inv.invoiceNumber as string) ?? '',
          DocumentDate: date(inv.invoiceDate),
          InvoiceNo: (inv.invoiceNumber as string) ?? '',
          InvoiceDate: date(inv.invoiceDate),
          DueDate: date(inv.dueDate),
        },
        lines: items.map(lineFields),
        specialTerms: [],
        standardTerms: [],
        queryContacts: [],
      };
    }

    /**
     * A payslip (§30).
     *
     * Read entirely from the payslip's own snapshot — never recomputed. That is
     * the whole point of the snapshot: a payslip reprinted two years later
     * prints what was issued, not what the current salary components and
     * statutory rates would produce today.
     */
    case 'PAYSLIP': {
      const [slip, company] = await Promise.all([getPayslipForPrint(tenantId, documentId), getCompanyHeader(tenantId)]);

      const overtimeMinutes = slip.overtimeMinutes ?? 0;
      const overtimeHours = overtimeMinutes > 0 ? `${Math.floor(overtimeMinutes / 60)}h ${overtimeMinutes % 60}m` : '';

      return {
        fields: {
          ...companyFields(company as unknown as Record<string, unknown> | null),
          DocumentTitle: 'PAYSLIP',
          DocumentNo: slip.documentNumber ?? '',
          DocumentDate: date(slip.createdAt),

          PayslipNumber: slip.documentNumber ?? '',
          PayPeriod: slip.periodLabel,
          PayPeriodStart: date(slip.periodStart),
          PayPeriodEnd: date(slip.periodEnd),

          EmployeeName: slip.employeeName,
          EmployeeCode: slip.employeeCode,
          EmployeeFatherName: slip.fatherName ?? '',
          EmployeeDesignation: slip.designation ?? '',
          EmployeeDepartment: slip.department ?? '',
          EmployeeJoiningDate: date(slip.joiningDate),
          EmployeePan: slip.pan ?? '',
          EmployeeUan: slip.uan ?? '',
          EmployeeEsic: slip.esiNumber ?? '',
          EmployeeBankName: slip.bankName ?? '',
          // Masked here rather than at the edge: a template author should not be
          // able to print a full account number by picking the wrong token.
          EmployeeBankAccount: maskAccount(slip.bankAccountNumber),
          EmployeeBankIfsc: slip.bankIfsc ?? '',

          PayrollDays: qty(slip.payrollDays),
          PayableDays: qty(slip.payableDays),
          WeekOffDays: qty(slip.weekOffDays),
          FhNhDays: qty(slip.fhNhDays),
          LopDays: qty(slip.lopDays),
          PaidLeaveDays: qty(slip.paidLeaveDays),
          OvertimeHours: overtimeHours,

          GrossEarnings: money(slip.grossEarnings),
          TotalDeductions: money(slip.totalDeductions),
          EmployerContributions: money(slip.employerContributions),
          NetPay: money(slip.netPay),
          NetPayInWords: amountInWords(num(slip.netPay)),
          PfWages: money(slip.pfWages),
          EsiWages: money(slip.esiWages),
        },
        lines: slip.items.map((item, index) => ({
          SlNo: String(index + 1),
          ComponentCode: item.componentCode,
          ComponentName: item.componentName,
          ComponentKind: item.kind === 'EARNING' ? 'Earning' : item.kind === 'DEDUCTION' ? 'Deduction' : 'Employer',
          ComponentFullAmount: money(item.fullAmount),
          ComponentAmount: money(item.amount),
          ComponentNote: item.calculationNote ?? '',
        })),
        specialTerms: [],
        standardTerms: [],
        queryContacts: [],
      };
    }

    case 'PROPOSAL':
      // Proposals are priced through the quotation they become; there is no
      // standalone proposal print today, so this is refused rather than
      // rendered from an empty context.
      throw new NotFoundError('Proposal printing');
  }
}
