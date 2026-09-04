import type { QuotationStatus, RequisitionPriority, RequisitionStatus, RfqStatus } from '@pon/shared';
import type { Numeric } from './purchase.models';

export interface RequisitionItem {
  id: string;
  lineNumber: number;
  productId: string;
  productName: string;
  sku: string;
  description: string | null;
  requestedQuantity: Numeric;
  uomId: string | null;
  requiredDate: string | null;
  estimatedRate: Numeric;
  estimatedAmount: Numeric;
}

export interface Requisition {
  id: string;
  prNumber: string;
  prDate: string;
  requestedById: string | null;
  departmentId: string | null;
  branchId: string | null;
  warehouseId: string | null;
  requiredDate: string | null;
  priority: RequisitionPriority;
  remarks: string | null;
  status: RequisitionStatus;
  approvedById: string | null;
  approvedAt: string | null;
  approvalComments: string | null;
  rejectedReason: string | null;
  estimatedValue: Numeric;
  createdAt: string;
  items: RequisitionItem[];
}

/** The list endpoint returns the header only — no items. */
export type RequisitionListRow = Omit<Requisition, 'items'>;

export interface SourceableRequisition {
  id: string;
  prNumber: string;
  prDate: string;
  priority: RequisitionPriority;
  estimatedValue: Numeric;
}

export interface RequisitionLineForRfq {
  productId: string;
  productName: string;
  sku: string;
  description: string | null;
  requestedQuantity: Numeric;
  uomId: string | null;
}

export interface RfqItem {
  id: string;
  lineNumber: number;
  productId: string;
  productName: string;
  sku: string;
  description: string | null;
  requestedQuantity: Numeric;
  uomId: string | null;
}

export interface RfqSupplier {
  id: string;
  supplierId: string;
  supplierName: string;
  supplierCode: string;
  sentAt: string | null;
  respondedAt: string | null;
}

export interface RfqQuotationSummary {
  id: string;
  quotationNumber: string;
  supplierId: string;
  supplierName: string;
  grandTotal: Numeric;
  deliveryDays: number | null;
  status: QuotationStatus;
}

export interface Rfq {
  id: string;
  rfqNumber: string;
  rfqDate: string;
  purchaseRequisitionId: string | null;
  requiredDate: string | null;
  buyerId: string | null;
  currency: string;
  terms: string | null;
  remarks: string | null;
  status: RfqStatus;
  sentAt: string | null;
  closedAt: string | null;
  createdAt: string;
  items: RfqItem[];
  suppliers: RfqSupplier[];
  quotations: RfqQuotationSummary[];
}

export interface RfqListRow {
  id: string;
  rfqNumber: string;
  rfqDate: string;
  requiredDate: string | null;
  currency: string;
  status: RfqStatus;
  sentAt: string | null;
  createdAt: string;
  supplierCount: number;
  respondedCount: number;
}

export interface QuotationItem {
  id: string;
  lineNumber: number;
  productId: string;
  productName: string;
  sku: string;
  description: string | null;
  quantity: Numeric;
  uomId: string | null;
  unitRate: Numeric;
  discountPercent: Numeric;
  discountAmount: Numeric;
  taxPercent: Numeric;
  taxAmount: Numeric;
  freight: Numeric;
  lineTotal: Numeric;
}

export interface Quotation {
  id: string;
  quotationNumber: string;
  quotationDate: string;
  supplierId: string;
  rfqId: string | null;
  supplierReference: string | null;
  validUntil: string | null;
  currency: string;
  paymentTerms: string | null;
  deliveryTerms: string | null;
  deliveryDays: number | null;
  remarks: string | null;
  grossAmount: Numeric;
  discountAmount: Numeric;
  taxableAmount: Numeric;
  taxAmount: Numeric;
  freightAmount: Numeric;
  otherCharges: Numeric;
  roundOff: Numeric;
  grandTotal: Numeric;
  status: QuotationStatus;
  selectedAt: string | null;
  convertedPurchaseOrderId: string | null;
  createdAt: string;
  items: QuotationItem[];
}

export interface QuotationListRow {
  id: string;
  quotationNumber: string;
  quotationDate: string;
  supplierId: string;
  supplierName: string;
  rfqId: string | null;
  rfqNumber: string | null;
  currency: string;
  grandTotal: Numeric;
  deliveryDays: number | null;
  validUntil: string | null;
  status: QuotationStatus;
  createdAt: string;
}

/* --------------------------- Comparison --------------------------- */

export interface ComparisonCell {
  quotationId: string;
  supplierId: string;
  unitRate: number;
  discountAmount: number;
  taxAmount: number;
  freight: number;
  lineTotal: number;
}

export interface ComparisonRow {
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  cells: ComparisonCell[];
  bestQuotationId: string | null;
  bestSupplierId: string | null;
  bestLineTotal: number | null;
  /** True when two or more suppliers tie on the cheapest line total. */
  tied: boolean;
}

export interface ComparisonQuotation {
  id: string;
  quotationNumber: string;
  supplierId: string;
  supplierName: string;
  currency: string;
  grandTotal: Numeric;
  deliveryDays: number | null;
  paymentTerms: string | null;
  validUntil: string | null;
  status: QuotationStatus;
}

export interface QuotationComparison {
  rfq: { id: string; rfqNumber: string; status: RfqStatus };
  quotations: ComparisonQuotation[];
  rows: ComparisonRow[];
  bestOverall: { quotationId: string; supplierId: string; grandTotal: number; tied: boolean } | null;
}