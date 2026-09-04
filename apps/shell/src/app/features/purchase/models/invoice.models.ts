import type { InvoiceStatus, PaymentMethod } from '@pon/shared';
import type { Numeric, Supplier, Warehouse } from './purchase.models';

export interface InvoiceItem {
  id: string;
  lineNumber: number;
  productId: string;
  productName: string;
  productCode: string;
  sku: string;
  description: string | null;
  hsnSacCode: string | null;
  quantity: Numeric;
  unitRate: Numeric;
  discountPercent: Numeric;
  discountAmount: Numeric;
  taxableAmount: Numeric;
  taxPercent: Numeric;
  cgstAmount: Numeric;
  sgstAmount: Numeric;
  igstAmount: Numeric;
  cessPercent: Numeric;
  cessAmount: Numeric;
  lineTotal: Numeric;
}

export interface InvoicePayment {
  id: string;
  paymentDate: string;
  amount: Numeric;
  method: PaymentMethod;
  referenceNumber: string | null;
  remarks: string | null;
  createdAt: string;
}

/** Company header block for the printed copy, drawn from the tenant record. */
export interface InvoiceCompany {
  companyName: string;
  legalName: string | null;
  email: string;
  mobile: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  taxGstNumber: string | null;
  logoUrl: string | null;
}

export interface PurchaseInvoice {
  id: string;
  invoiceNumber: string;
  supplierInvoiceNumber: string | null;
  invoiceDate: string;
  dueDate: string | null;
  supplierId: string;
  purchaseOrderId: string | null;
  grnId: string | null;
  warehouseId: string | null;
  currency: string;
  paymentTerms: string | null;
  creditDays: number | null;
  /** '1' when the supply crossed a state line, so tax sits in IGST. */
  isInterState: Numeric;
  placeOfSupply: string | null;
  grossAmount: Numeric;
  discountAmount: Numeric;
  taxableAmount: Numeric;
  cgstAmount: Numeric;
  sgstAmount: Numeric;
  igstAmount: Numeric;
  cessAmount: Numeric;
  totalTaxAmount: Numeric;
  freightAmount: Numeric;
  otherCharges: Numeric;
  roundOff: Numeric;
  invoiceTotal: Numeric;
  paidAmount: Numeric;
  outstandingAmount: Numeric;
  status: InvoiceStatus;
  verifiedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  documentVersion: number;
  notes: string | null;
  createdAt: string;
  /** False when a state was missing and the split defaulted to intra-state. */
  taxSplitDetermined: boolean;
  items: InvoiceItem[];
  payments: InvoicePayment[];
  company: InvoiceCompany | null;
  supplier: Supplier | null;
  warehouse: Warehouse | null;
  purchaseOrder: { poNumber: string; poDate: string } | null;
  grn: { grnNumber: string; grnDate: string } | null;
}

export interface InvoiceListRow {
  id: string;
  invoiceNumber: string;
  supplierInvoiceNumber: string | null;
  invoiceDate: string;
  dueDate: string | null;
  supplierId: string;
  supplierName: string;
  purchaseOrderId: string | null;
  poNumber: string | null;
  grnId: string | null;
  grnNumber: string | null;
  warehouseId: string | null;
  warehouseName: string | null;
  currency: string;
  taxableAmount: Numeric;
  totalTaxAmount: Numeric;
  invoiceTotal: Numeric;
  paidAmount: Numeric;
  outstandingAmount: Numeric;
  status: InvoiceStatus;
  createdAt: string;
}

export interface UninvoicedGrn {
  id: string;
  grnNumber: string;
  grnDate: string;
  supplierId: string;
  supplierName: string;
  totalValue: Numeric;
}

export interface GrnForInvoicing {
  grn: {
    id: string;
    grnNumber: string;
    grnDate: string;
    supplierId: string;
    purchaseOrderId: string;
    warehouseId: string;
    supplierInvoiceNumber: string | null;
  };
  alreadyInvoicedAs: string | null;
  lines: Array<{
    productId: string;
    productName: string;
    sku: string;
    hsnSacCode: string | null;
    quantity: Numeric;
    unitRate: Numeric;
  }>;
}
