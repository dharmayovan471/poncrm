import type { DeliveryStatus, PaymentMethod, SaleOrderStatus, SalesInvoiceStatus, SalesQuotationStatus } from '@pon/shared';

/**
 * Postgres `numeric` columns arrive as strings over JSON — kept as strings
 * here rather than parsed to `number`, so money and quantities are never
 * silently rounded through a JS float on the way to the screen. Matches
 * `purchase.models.ts`'s own `Numeric` convention exactly.
 */
export type Numeric = string;

/** Buyer-side header for a printable document copy — mirrors purchase.models.ts's own supplier-print shape. */
export interface PrintCustomer {
  customerName: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  gstNumber: string | null;
  mobile: string | null;
  email: string | null;
}

/** The seller's own company header for a printable document copy. */
export interface PrintCompany {
  companyName: string;
  legalName: string | null;
  email: string | null;
  mobile: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  taxGstNumber: string | null;
  logoUrl: string | null;
  /** Printed alongside GSTIN on outgoing documents. */
  panNumber: string | null;
  hsnCode: string | null;
  gemSellerId: string | null;
  landline: string | null;
  tagline: string | null;
}

export interface SalesQuotationItem {
  id: string;
  lineNumber: number;
  productId: string;
  productName: string;
  sku: string;
  /** Customer-facing part number, printed as the MPN column. */
  mpnNumber: string | null;
  description: string | null;
  quantity: Numeric;
  uomId: string | null;
  unitRate: Numeric;
  discountPercent: Numeric;
  discountAmount: Numeric;
  taxGroupId: string | null;
  taxPercent: Numeric;
  taxAmount: Numeric;
  lineTotal: Numeric;
}

export interface SalesQuotation {
  /** The template version this document was last generated with (spec §21); null until printed through a template. */
  templateVersionId?: string | null;
  id: string;
  tenantId: string;
  quotationNumber: string;
  quotationDate: string;
  validUntil: string | null;
  quotationTypeId: string | null;
  customerId: string;
  divisionId: string | null;
  contactId: string | null;
  opportunityId: string | null;
  salesTeamId: string | null;
  territoryId: string | null;
  currencyId: string | null;
  paymentTermId: string | null;
  subtotal: Numeric;
  orderDiscountPercent: Numeric;
  orderDiscountAmount: Numeric;
  taxAmount: Numeric;
  shippingCharge: Numeric;
  otherCharges: Numeric;
  roundOff: Numeric;
  grandTotal: Numeric;
  status: SalesQuotationStatus;
  convertedToSaleOrderId: string | null;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
  documentTitle: string | null;
  enquiryNumber: string | null;
  customerReference: string | null;
  validityDays: number | null;
  introNote: string | null;
  footerNote: string | null;
  specialTerms: TermLine[];
  standardTerms: string[];
  queryContacts: QueryContact[];
  checkedBy: string | null;
  items: SalesQuotationItem[];
  customer: PrintCustomer | null;
  company: PrintCompany | null;
  contact: QuotationContact | null;
}

/** One "M.O.Q. : 150 Nos" line in the printed SPECIAL TERMS block. */
export interface TermLine {
  label: string;
  value: string;
}

/** One entry in the printed "Queries to be addressed to" footer. */
export interface QueryContact {
  name: string;
  mobile?: string;
  email?: string;
}

/** The customer-side point of contact named on the printed copy. */
export interface QuotationContact {
  contactName: string;
  designation: string | null;
  mobile: string | null;
  email: string | null;
}

/** Denormalised row returned by the quotation list endpoint. */
export interface SalesQuotationListRow {
  id: string;
  quotationNumber: string;
  quotationDate: string;
  validUntil: string | null;
  customerId: string;
  customerName: string;
  grandTotal: Numeric;
  status: SalesQuotationStatus;
  convertedToSaleOrderId: string | null;
  createdAt: string;
}

export interface SaleOrderItem {
  id: string;
  lineNumber: number;
  productId: string;
  productName: string;
  sku: string;
  /** Customer-facing part number, printed as the MPN NO column. */
  mpnNumber: string | null;
  description: string | null;
  warehouseId: string | null;
  quantity: Numeric;
  uomId: string | null;
  unitRate: Numeric;
  discountPercent: Numeric;
  discountAmount: Numeric;
  taxGroupId: string | null;
  taxPercent: Numeric;
  taxAmount: Numeric;
  lineTotal: Numeric;
  reservedQuantity: Numeric;
  dispatchedQuantity: Numeric;
  isBackordered: boolean;
}

export interface SaleOrderApproval {
  id: string;
  approvalLevel: number;
  approverId: string;
  decision: 'APPROVED' | 'REJECTED';
  comments: string | null;
  decidedAt: string;
}

export interface SaleOrderStatusHistoryEntry {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  changedBy: string | null;
  changedAt: string;
  remarks: string | null;
}

export interface SaleOrder {
  /** The template version this document was last generated with (spec §21); null until printed through a template. */
  templateVersionId?: string | null;
  id: string;
  tenantId: string;
  orderNumber: string;
  orderDate: string;
  expectedDeliveryDate: string | null;
  orderTypeId: string | null;
  customerId: string;
  divisionId: string | null;
  contactId: string | null;
  sourceQuotationId: string | null;
  sourceOpportunityId: string | null;
  salesTeamId: string | null;
  territoryId: string | null;
  currencyId: string | null;
  paymentTermId: string | null;
  warehouseId: string;
  billingAddress: string | null;
  shippingAddress: string | null;
  subtotal: Numeric;
  orderDiscountPercent: Numeric;
  orderDiscountAmount: Numeric;
  taxAmount: Numeric;
  shippingCharge: Numeric;
  otherCharges: Numeric;
  roundOff: Numeric;
  grandTotal: Numeric;
  status: SaleOrderStatus;
  requiredApprovalLevels: number;
  currentApprovalLevel: number;
  approvedAt: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  allowBackorder: boolean;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
  items: SaleOrderItem[];
  approvals: SaleOrderApproval[];
  statusHistory: SaleOrderStatusHistoryEntry[];
  customer: PrintCustomer | null;
  company: PrintCompany | null;
  /** Every enquiry this order fulfils — one order may consolidate several. */
  sourceOpportunities: Array<{ id: string; opportunityNumber: string; opportunityName: string }>;

  // --- Printed document fields ---------------------------------------------
  billToParty: PartyBlock | null;
  shipToParty: PartyBlock | null;
  customerPoNumber: string | null;
  customerPoDate: string | null;
  enquiryNumber: string | null;
  enquiryDate: string | null;
  amendmentReference: string | null;
  deliveryTypeId: string | null;
  poScheduleDate: string | null;
  commitmentDate: string | null;
  deliveryTerm: string | null;
  pbgPsdRequired: boolean;
  ldApplicable: boolean;
  rmClearanceRequired: boolean;
  pdiRequired: boolean;
  faiRequired: boolean;
  warrantyTerms: string | null;
  drawingApprovalDate: string | null;
  swoNumber: string | null;
  swoScheduleDate: string | null;
  pwoNumber: string | null;
  pwoScheduleDate: string | null;
  dapNumber: string | null;
  freightPercent: Numeric | null;
  freightTaxPercent: Numeric | null;
  freightTaxAmount: Numeric;
  proformaInvoiceNumber: string | null;
  proformaInvoiceDate: string | null;
  checkedBy: string | null;

  /**
   * Read back from the linked quotation, delivery and invoice at print time —
   * the order sheet displays them, but those documents own them.
   */
  sourceQuotationNumber: string | null;
  sourceQuotationDate: string | null;
  deliveryTypeName: string | null;
  paymentTermName: string | null;
  dispatchDate: string | null;
  docketNumber: string | null;
  ewayBillNumber: string | null;
  qcReportDate: string | null;
  qcVerifiedBy: string | null;
  transporterName: string | null;
  vehicleNumber: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  paidAmount: Numeric | null;

  /** The commercial chain behind this order — null when it was raised directly rather than from a quotation. */
  commercialHistory: CommercialHistory | null;
}

/** Proposal → Quotation → Revisions → Negotiation → this order (spec §25). */
export interface CommercialHistory {
  proposal: { id: string; proposalNumber: string; status: ProposalStatus } | null;
  quotation: { id: string; quotationNumber: string; quotationDate: string; grandTotal: Numeric } | null;
  revisions: Array<{
    id: string;
    revisionNumber: number;
    reason: string;
    grandTotal: Numeric;
    status: 'ACTIVE' | 'SUPERSEDED';
    createdAt: string;
  }>;
  negotiation: {
    id: string;
    negotiationNumber: string;
    status: NegotiationStatus;
    currentOffer: Numeric;
    proposedPrice: Numeric | null;
  } | null;
  /** The exact revision this order was converted from. */
  convertedRevisionNumber: number | null;
}

/** A Bill-To / Ship-To block exactly as printed on the order. */
export interface PartyBlock {
  name: string;
  address: string;
  gstNumber?: string;
  pocName?: string;
  contactNumber?: string;
  email?: string;
}

/** Denormalised row returned by the sale order list endpoint. */
export interface SaleOrderListRow {
  id: string;
  orderNumber: string;
  orderDate: string;
  expectedDeliveryDate: string | null;
  customerId: string;
  customerName: string;
  warehouseId: string;
  warehouseName: string;
  grandTotal: Numeric;
  status: SaleOrderStatus;
  createdAt: string;
}

export interface SalesDashboardSummary {
  totalOrderValue: number;
  currentMonthOrderValue: number;
  pendingApprovalOrders: number;
  confirmedOrders: number;
  awaitingDeliveryOrders: number;
  cancelledOrders: number;
  cancelledValue: number;
  openQuotations: number;
  activeCustomers: number;
  committedOrderCount: number;
  customerOutstanding: number;
  customerOverdue: number;
  outstandingInvoiceCount: number;
}

export interface SalesMonthValuePoint {
  month: string;
  value: number;
  orders: number;
}

export interface SalesNamedValue {
  value: number;
  orders: number;
}

export interface SalesDashboardFulfillment {
  ordered: number;
  reserved: number;
  dispatched: number;
  fulfillmentRate: number;
}

export interface SalesDashboardOverdueOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  expectedDeliveryDate: string;
  daysOverdue: number;
  pendingQuantity: number;
  grandTotal: number;
}

export interface SalesDashboardDeliveryPerformance {
  dueToday: number;
  dueTomorrow: number;
  dueThisWeek: number;
  overdue: number;
  onTimeDeliveryPercent: number | null;
  onTimeCount: number;
  lateCount: number;
  overdueOrders: SalesDashboardOverdueOrder[];
}

export interface SalesDashboardPendingApproval {
  id: string;
  orderNumber: string;
  customerName: string;
  grandTotal: number;
  pendingSince: string;
  hoursPending: number;
}

export interface SalesDashboardApprovalSummary {
  pendingCount: number;
  pendingValue: number;
  averageApprovalHours: number | null;
  rejectedCount: number;
  pendingLongest: SalesDashboardPendingApproval[];
}

export interface SalesDashboardAgingCustomer {
  customerId: string;
  customerName: string;
  outstanding: number;
  overdue: number;
  invoiceCount: number;
}

export interface SalesDashboardPaymentAging {
  totalOutstanding: number;
  invoiceCount: number;
  overdue: number;
  collectionPercent: number;
  aging: { current: number; d0to30: number; d31to60: number; d61to90: number; d90plus: number };
  topCustomers: SalesDashboardAgingCustomer[];
}

export interface SalesDashboardTeamPerformance {
  teamId: string;
  teamName: string;
  orders: number;
  value: number;
}

export interface SalesDashboardRecentOrder {
  id: string;
  orderNumber: string;
  orderDate: string;
  customerName: string;
  grandTotal: Numeric;
  status: SaleOrderStatus;
}

export interface SalesDashboardInsight {
  tone: 'positive' | 'warning';
  message: string;
}

export interface SalesDashboard {
  summary: SalesDashboardSummary;
  trend: SalesMonthValuePoint[];
  byCustomer: Array<{ customerId: string; customerName: string; value: number; orders: number }>;
  byProduct: Array<{ productId: string; productName: string; sku: string; quantity: number; value: number }>;
  byWarehouse: Array<{ warehouseId: string; warehouseName: string; value: number; orders: number }>;
  byDivision: Array<{ divisionId: string; divisionName: string; value: number; orders: number }>;
  statusBreakdown: Array<{ status: SaleOrderStatus; count: number }>;
  fulfillment: SalesDashboardFulfillment;
  deliveryPerformance: SalesDashboardDeliveryPerformance;
  approvalSummary: SalesDashboardApprovalSummary;
  paymentAging: SalesDashboardPaymentAging;
  teamPerformance: SalesDashboardTeamPerformance[];
  recentOrders: SalesDashboardRecentOrder[];
  insights: SalesDashboardInsight[];
  /** Proposal → Quotation → Negotiation → Accepted → Order (spec §27). */
  commercialPipeline: CommercialPipeline;
}

export interface CommercialPipeline {
  stages: Array<{ label: string; documents: number; value: number }>;
  quotationToOrderPercent: number;
  /** Of the proposals raised, how many became a quotation — not quotations ÷ proposals, which most quotations never pass through. */
  proposalToQuotationPercent: number;
}

/** §28 Negotiation Dashboard. */
export interface NegotiationDashboard {
  summary: {
    open: number;
    customerCounterOffers: number;
    pendingApproval: number;
    accepted: number;
    rejected: number;
    averageNegotiationDays: number;
    /** Unweighted mean of each settled deal's own discount — a small deal counts as much as a large one. */
    averageDiscountPercent: number;
    negotiatedValue: number;
    openingValue: number;
    winRatePercent: number;
    total: number;
  };
  bySalesperson: NegotiationGroupRow[];
  byCustomer: NegotiationGroupRow[];
  discountTrend: Array<{
    month: string;
    negotiations: number;
    settledCount: number;
    openingValue: number;
    settledValue: number;
    /** Value-weighted across settled deals — deliberately a different statistic from the headline average. */
    discountPercent: number;
  }>;
  topOpen: Array<{
    id: string;
    customerName: string;
    negotiatedBy: string;
    status: NegotiationStatus;
    openingValue: number;
    latestOffer: number;
    awaitingApproval: boolean;
  }>;
}

export interface NegotiationGroupRow {
  name: string;
  /** Every negotiation in the group — the workload. */
  negotiations: number;
  /** How many of those actually settled; only these contribute the value figures below. */
  settledCount: number;
  openingValue: number;
  settledValue: number;
  concession: number;
  discountPercent: number;
}

/** A sale order line still open to deliver, as returned by the deliverable-lines endpoint. */
export interface DeliverableLine {
  id: string;
  lineNumber: number;
  productId: string;
  warehouseId: string | null;
  quantity: Numeric;
  unitRate: Numeric;
  dispatchedQuantity: Numeric;
  reservedQuantity: Numeric;
  pendingQuantity: number;
}

export interface DeliverableSaleOrder {
  id: string;
  orderNumber: string;
  customerId: string;
  warehouseId: string;
  status: SaleOrderStatus;
}

export interface DeliveryItem {
  id: string;
  lineNumber: number;
  saleOrderItemId: string;
  productId: string;
  productName: string;
  sku: string;
  deliveredQuantity: Numeric;
  unitRate: Numeric;
  lineValue: Numeric;
  returnedQuantity: Numeric;
  batchNumber: string | null;
  serialNumbers: string[] | null;
  remarks: string | null;
}

export interface Delivery {
  id: string;
  deliveryNumber: string;
  deliveryDate: string;
  deliveryTypeId: string | null;
  saleOrderId: string;
  orderNumber: string;
  warehouseId: string;
  warehouseName: string;
  warehouseAddressLine1: string | null;
  warehouseCity: string | null;
  warehouseState: string | null;
  warehousePostalCode: string | null;
  dispatchedById: string | null;
  transporterId: string | null;
  transporterName: string | null;
  vehicleId: string | null;
  vehicleNumber: string | null;
  driverId: string | null;
  driverName: string | null;
  trackingNumber: string | null;
  /** The transporter's own consignment reference, and the statutory e-way bill. */
  docketNumber: string | null;
  ewayBillNumber: string | null;
  /** QC sign-off for this consignment — printed on the sale order's quality-control block. */
  qcReportDate: string | null;
  qcVerifiedBy: string | null;
  shippingAddress: string | null;
  receivedByName: string | null;
  remarks: string | null;
  status: DeliveryStatus;
  postedAt: string | null;
  totalDeliveredQuantity: Numeric;
  totalValue: Numeric;
  createdAt: string;
  items: DeliveryItem[];
  customer: PrintCustomer | null;
  company: PrintCompany | null;
}

/** Denormalised row returned by the delivery list endpoint. */
export interface DeliveryListRow {
  id: string;
  deliveryNumber: string;
  deliveryDate: string;
  saleOrderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  warehouseName: string;
  trackingNumber: string | null;
  status: DeliveryStatus;
  totalDeliveredQuantity: Numeric;
  totalValue: Numeric;
  postedAt: string | null;
  createdAt: string;
}

export interface Transporter {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  isActive: boolean;
}

export interface Vehicle {
  id: string;
  vehicleNumber: string;
  vehicleTypeId: string | null;
  driverId: string | null;
  isActive: boolean;
}

export interface Driver {
  id: string;
  name: string;
  licenseNumber: string | null;
  phone: string | null;
  isActive: boolean;
}

export interface SalesInvoiceItem {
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
  taxGroupId: string | null;
  taxPercent: Numeric;
  taxAmount: Numeric;
  lineTotal: Numeric;
}

export interface SalesInvoicePayment {
  id: string;
  paymentDate: string;
  amount: Numeric;
  method: PaymentMethod;
  referenceNumber: string | null;
  remarks: string | null;
  createdAt: string;
}

export interface SalesInvoice {
  /** The template version this document was last generated with (spec §21); null until printed through a template. */
  templateVersionId?: string | null;
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  customerId: string;
  customerName: string;
  divisionId: string | null;
  saleOrderId: string;
  orderNumber: string;
  deliveryId: string | null;
  subtotal: Numeric;
  orderDiscountPercent: Numeric;
  orderDiscountAmount: Numeric;
  taxAmount: Numeric;
  shippingCharge: Numeric;
  otherCharges: Numeric;
  roundOff: Numeric;
  invoiceTotal: Numeric;
  paidAmount: Numeric;
  outstandingAmount: Numeric;
  status: SalesInvoiceStatus;
  cancelledAt: string | null;
  cancelReason: string | null;
  notes: string | null;
  createdAt: string;
  items: SalesInvoiceItem[];
  payments: SalesInvoicePayment[];
  customer: PrintCustomer | null;
  company: PrintCompany | null;
}

/** Denormalised row returned by the sales invoice list endpoint. */
export interface SalesInvoiceListRow {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  customerId: string;
  customerName: string;
  saleOrderId: string;
  orderNumber: string;
  deliveryId: string | null;
  invoiceTotal: Numeric;
  paidAmount: Numeric;
  outstandingAmount: Numeric;
  status: SalesInvoiceStatus;
  createdAt: string;
}

export interface UninvoicedDelivery {
  id: string;
  deliveryNumber: string;
  deliveryDate: string;
  saleOrderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  totalValue: Numeric;
}

export interface DeliveryForInvoicing {
  delivery: {
    id: string;
    deliveryNumber: string;
    deliveryDate: string;
    saleOrderId: string;
  };
  alreadyInvoicedAs: string | null;
  lines: Array<{
    productId: string;
    productName: string;
    sku: string;
    quantity: Numeric;
    unitRate: Numeric;
  }>;
}

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------

export interface PriceListRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  currencyId: string | null;
  currencyCode: string | null;
  validFrom: string | null;
  validTo: string | null;
  isDefault: boolean;
  isActive: boolean;
  /** How many products the list prices, and how many customers depend on it. */
  itemCount: number;
  customerCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PriceListItemRow {
  id: string;
  priceListId: string;
  productId: string;
  productCode: string;
  productName: string;
  mpnNumber: string | null;
  uomCode: string | null;
  /** Shown beside the list rate so the difference from the standard price is visible while editing. */
  standardSellingPrice: Numeric;
  unitPrice: Numeric;
  minQuantity: Numeric;
  discountPercent: Numeric;
  updatedAt: string;
}

export interface CustomerSpecialPriceRow {
  id: string;
  customerId: string;
  customerName: string;
  customerCode: string;
  productId: string;
  productCode: string;
  productName: string;
  mpnNumber: string | null;
  standardSellingPrice: Numeric;
  unitPrice: Numeric;
  minQuantity: Numeric;
  validFrom: string | null;
  validTo: string | null;
  reference: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** What `/sales/pricing/resolve` answers — the rate, and where it came from. */
export interface ResolvedPrice {
  productId: string;
  unitPrice: number;
  source: 'CUSTOMER_SPECIAL' | 'PRICE_LIST' | 'STANDARD' | 'NONE';
  sourceLabel: string;
  sourceId?: string;
  listPrice?: number;
  discountPercent?: number;
}

// ---------------------------------------------------------------------------
// Quotation revisions
// ---------------------------------------------------------------------------

export interface QuotationRevision {
  id: string;
  quotationId: string;
  revisionNumber: number;
  reason: string;
  grandTotal: Numeric;
  status: 'ACTIVE' | 'SUPERSEDED';
  negotiationId: string | null;
  createdBy: string;
  createdAt: string;
}

export interface RevisionFieldChange {
  field: string;
  label: string;
  from: string | number | null;
  to: string | number | null;
}

export interface RevisionItemChange {
  changeType: 'ADDED' | 'REMOVED' | 'MODIFIED';
  productId: string;
  fields: RevisionFieldChange[];
}

export interface RevisionComparison {
  from: { revisionNumber: number; grandTotal: string };
  to: { revisionNumber: number; grandTotal: string };
  headerChanges: RevisionFieldChange[];
  itemChanges: RevisionItemChange[];
}

// ---------------------------------------------------------------------------
// Negotiation
// ---------------------------------------------------------------------------

export type NegotiationStatus =
  | 'OPEN'
  | 'UNDER_DISCUSSION'
  | 'CUSTOMER_COUNTER_OFFER'
  | 'INTERNAL_REVIEW'
  | 'APPROVED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'CLOSED';

export interface NegotiationListRow {
  id: string;
  negotiationNumber: string;
  quotationId: string;
  quotationNumber: string;
  negotiationDate: string;
  currentOffer: Numeric;
  proposedPrice: Numeric | null;
  customerExpectedPrice: Numeric | null;
  status: NegotiationStatus;
  requiredApprovalLevels: number;
  currentApprovalLevel: number;
}

export interface NegotiationEvent {
  id: string;
  eventType: string;
  amount: Numeric | null;
  notes: string | null;
  createdAt: string;
  createdByName: string;
}

export interface NegotiationApproval {
  id: string;
  approvalLevel: number;
  decision: 'APPROVED' | 'REJECTED';
  comments: string | null;
  decidedAt: string;
  approverName: string;
}

export interface NegotiationDetail {
  id: string;
  negotiationNumber: string;
  quotationId: string;
  quotationRevisionId: string | null;
  negotiationDate: string;
  negotiatedByName: string;
  customerContactId: string | null;
  negotiationType: string | null;
  customerRequest: string | null;
  currentOffer: Numeric;
  customerExpectedPrice: Numeric | null;
  proposedPrice: Numeric | null;
  discountPercent: Numeric | null;
  commercialTerms: string | null;
  paymentTerms: string | null;
  deliveryTerms: string | null;
  validUntil: string | null;
  remarks: string | null;
  status: NegotiationStatus;
  nextFollowUpAt: string | null;
  requiredApprovalLevels: number;
  currentApprovalLevel: number;
  resultingRevisionId: string | null;
  closedAt: string | null;
  events: NegotiationEvent[];
  approvals: NegotiationApproval[];
}

// ---------------------------------------------------------------------------
// Proposal
// ---------------------------------------------------------------------------

export type ProposalStatus =
  | 'DRAFT'
  | 'PREPARED'
  | 'INTERNAL_REVIEW'
  | 'SUBMITTED'
  | 'CUSTOMER_REVIEW'
  | 'NEGOTIATION'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'CONVERTED';

export interface ProposalListRow {
  id: string;
  proposalNumber: string;
  opportunityId: string;
  customerId: string;
  customerName: string;
  proposalDate: string;
  validUntil: string | null;
  status: ProposalStatus;
  currentVersion: number;
  preparedByName: string;
}

export interface ProposalVersion {
  id: string;
  proposalId: string;
  versionNumber: number;
  reason: string | null;
  status: 'ACTIVE' | 'SUPERSEDED';
  createdAt: string;
  snapshot: {
    divisionId: string | null;
    contactId: string | null;
    validUntil: string | null;
    executiveSummary: string | null;
    customerRequirement: string | null;
    solutionDescription: string | null;
    scopeOfWork: string | null;
    deliverables: string | null;
    implementationPlan: string | null;
    commercialSummary: string | null;
    termsConditions: string | null;
  };
}

export interface ProposalDetail {
  id: string;
  proposalNumber: string;
  opportunityId: string;
  customerId: string;
  divisionId: string | null;
  contactId: string | null;
  proposalDate: string;
  validUntil: string | null;
  preparedBy: string;
  executiveSummary: string | null;
  customerRequirement: string | null;
  solutionDescription: string | null;
  scopeOfWork: string | null;
  deliverables: string | null;
  implementationPlan: string | null;
  commercialSummary: string | null;
  termsConditions: string | null;
  status: ProposalStatus;
  currentVersion: number;
  convertedToQuotationId: string | null;
  versions: ProposalVersion[];
}

// ---------------------------------------------------------------------------
// Terms & Conditions sets
// ---------------------------------------------------------------------------

/**
 * Reusable wording for a document type. STANDARD carries the numbered clause
 * list; SPECIAL carries the label:value block. A document that uses a set
 * copies its wording rather than referencing it, so editing a set here never
 * rewrites terms on a document already sent.
 */
export interface TermsSet {
  id: string;
  kind: 'STANDARD' | 'SPECIAL';
  documentType: string;
  name: string;
  description: string | null;
  clauses: string[];
  terms: TermLine[];
  isDefault: boolean;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/* ---------------------------------------------------------- delivery plan */

export interface DeliveryPlanItem {
  id: string;
  lineNumber: number;
  productId: string;
  productName: string;
  sku: string | null;
  uom: string | null;
  quantity: string;
  dispatchedQuantity: string;
  plannedQuantity: number;
  unplannedQuantity: number;
}

export interface DeliveryPlanLot {
  id: string;
  saleOrderItemId: string;
  scheduleDate: string;
  quantity: number;
  deliveryAddress: string | null;
  remarks: string | null;
  deliveredQuantity: number;
  pendingQuantity: number;
  status: 'PENDING' | 'PARTIAL' | 'DELIVERED';
}

export interface DeliveryPlan {
  order: { id: string; orderNumber: string; status: string; shippingAddress: string | null; expectedDeliveryDate: string | null };
  items: DeliveryPlanItem[];
  lots: DeliveryPlanLot[];
}

export interface DeliveryPlanBoardRow {
  scheduleId: string | null;
  planned: boolean;
  saleOrderId: string;
  saleOrderItemId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  productId: string;
  productName: string;
  sku: string | null;
  uom: string | null;
  warehouseId: string;
  warehouseName: string | null;
  inStock: number;
  dueDate: string;
  pendingQuantity: number;
  deliveredQuantity: number;
  lotQuantity: number;
  address: string | null;
  remarks: string | null;
}

export interface DeliveryPlanBoard {
  today: string;
  rows: DeliveryPlanBoardRow[];
  summary: { overdue: number; today: number; thisWeek: number; later: number; unplanned: number; shortOfStock: number };
}
