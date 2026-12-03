import type {
  AmendmentChangeType,
  AmendmentScope,
  GrnStatus,
  PoStatus,
  ProductType,
  PurchaseReturnStatus,
  ReturnReason,
  StockTxnType,
  SupplierStatus,
} from '@pon/shared';

/**
 * Postgres `numeric` columns arrive as strings over JSON — deliberately kept
 * as strings here rather than parsed to `number`, so money and quantities are
 * never silently rounded through a JS float on the way to the screen.
 */
export type Numeric = string;

/**
 * Shared row shape for the six lookup masters. `parentId` is only populated
 * for product categories and `ratePercent` only for tax groups — both are
 * optional so one interface covers every variant.
 */
export interface LookupRow {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  description: string | null;
  parentId?: string | null;
  ratePercent?: Numeric | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Supplier {
  id: string;
  tenantId: string;
  supplierCode: string;
  supplierName: string;
  supplierTypeId: string | null;
  supplierCategoryId: string | null;
  contactPerson: string | null;
  email: string | null;
  mobile: string | null;
  alternateMobile: string | null;
  website: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  postalCode: string | null;
  gstNumber: string | null;
  panNumber: string | null;
  taxCategory: string | null;
  currency: string | null;
  paymentTerms: string | null;
  creditDays: number | null;
  creditLimit: Numeric | null;
  priceList: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankIfscSwift: string | null;
  bankBranch: string | null;
  status: SupplierStatus;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  tenantId: string;
  productCode: string;
  sku: string;
  productName: string;
  productCategoryId: string | null;
  subCategoryId: string | null;
  brandId: string | null;
  /** Setup-Master classification only — the model this product is a variant of. */
  modelId: string | null;
  /** CRM classification (Software/Hardware/AMC/...) — drives Question Template resolution. Distinct from `productType` below. */
  crmProductTypeId: string | null;
  productType: ProductType;
  description: string | null;
  uomId: string | null;
  purchaseUomId: string | null;
  salesUomId: string | null;
  conversionFactor: Numeric;
  taxGroupId: string | null;
  hsnSacCode: string | null;
  barcode: string | null;
  /** Manufacturer Part Number — searchable from Lead and Opportunity. */
  mpnNumber: string | null;
  imageUrl: string | null;
  minimumStock: Numeric;
  maximumStock: Numeric | null;
  reorderLevel: Numeric;
  reorderQuantity: Numeric;
  standardPurchasePrice: Numeric;
  standardSellingPrice: Numeric;
  costPrice: Numeric;
  minimumSellingPrice: Numeric | null;
  maximumSellingPrice: Numeric | null;
  batchEnabled: boolean;
  serialEnabled: boolean;
  expiryEnabled: boolean;
  isActive: boolean;
  /** Where this product is usable — independent flags, a product can be any combination. */
  isCrmProduct: boolean;
  isPurchaseItem: boolean;
  isInventoryItem: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Warehouse {
  id: string;
  tenantId: string;
  branchId: string | null;
  code: string;
  name: string;
  managerId: string | null;
  addressLine1: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  contactPerson: string | null;
  contactNumber: string | null;
  capacity: Numeric | null;
  gstNumber: string | null;
  warehouseType: 'RAW_MATERIAL' | 'WIP' | 'FINISHED_GOODS' | 'DISTRIBUTION';
  binTrackingEnabled: boolean;
  defaultPutawayStrategy: 'FIXED_BIN' | 'NEAREST_EMPTY' | 'ZONE_BY_CATEGORY' | 'MANUAL';
  defaultPickingStrategy: 'FIFO' | 'FEFO' | 'NEAREST_BIN' | 'FIXED_BIN';
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseOrderItem {
  id: string;
  purchaseOrderId: string;
  lineNumber: number;
  productId: string;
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
  receivedQuantity: Numeric;
}

export interface PurchaseOrderApproval {
  id: string;
  approvalLevel: number;
  approverId: string;
  decision: 'APPROVED' | 'REJECTED';
  comments: string | null;
  decidedAt: string;
}

export interface PurchaseOrder {
  id: string;
  tenantId: string;
  poNumber: string;
  poDate: string;
  supplierId: string;
  supplierContact: string | null;
  billingAddress: string | null;
  shippingAddress: string | null;
  branchId: string | null;
  warehouseId: string;
  buyerId: string | null;
  currency: string;
  paymentTerms: string | null;
  deliveryTerms: string | null;
  expectedDeliveryDate: string | null;
  grossAmount: Numeric;
  discountAmount: Numeric;
  taxableAmount: Numeric;
  taxAmount: Numeric;
  freightAmount: Numeric;
  otherCharges: Numeric;
  roundOff: Numeric;
  grandTotal: Numeric;
  status: PoStatus;
  requiredApprovalLevels: number;
  currentApprovalLevel: number;
  approvedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  remarks: string | null;
  /** 0 until the order is first amended. */
  amendmentNumber: number;
  lastAmendedAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: PurchaseOrderItem[];
  approvals: PurchaseOrderApproval[];
}

/** GET /purchase/orders/:id/print — what the A4 Purchase Order adds to the order itself. */
export interface PurchaseOrderPrintData {
  company: {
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
  } | null;
  supplier: Supplier | null;
  warehouse: Warehouse | null;
  buyerName: string | null;
  preparedBy: string | null;
  isInterState: boolean;
  placeOfSupply: string | null;
  /** Keyed by purchase order item id. */
  lines: Record<string, { productCode: string; productName: string; hsnSacCode: string | null; uom: string | null }>;
}

export interface PurchaseOrderAmendmentChange {
  id: string;
  scope: AmendmentScope;
  changeType: AmendmentChangeType;
  lineNumber: number | null;
  productName: string | null;
  fieldName: string;
  fieldLabel: string;
  oldValue: string | null;
  newValue: string | null;
}

export interface PurchaseOrderAmendment {
  id: string;
  purchaseOrderId: string;
  amendmentNumber: number;
  reason: string;
  grandTotalBefore: Numeric;
  grandTotalAfter: Numeric;
  statusBefore: string;
  status: 'PENDING_APPROVAL' | 'ACCEPTED' | 'REVERTED';
  revertedAt: string | null;
  amendedBy: string;
  amendedAt: string;
  changes: PurchaseOrderAmendmentChange[];
}

/** Denormalised row returned by the PO list endpoint. */
export interface PurchaseOrderListRow {
  id: string;
  poNumber: string;
  poDate: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  currency: string;
  grandTotal: Numeric;
  status: PoStatus;
  expectedDeliveryDate: string | null;
  createdAt: string;
}

export interface ReceivableLine extends PurchaseOrderItem {
  pendingQuantity: number;
}

export interface ReceivableLinesResponse {
  purchaseOrder: { id: string; poNumber: string; supplierId: string; warehouseId: string; status: PoStatus };
  lines: ReceivableLine[];
}

export interface GrnItem {
  id: string;
  lineNumber: number;
  purchaseOrderItemId: string;
  productId: string;
  productName: string;
  sku: string;
  receivedQuantity: Numeric;
  acceptedQuantity: Numeric;
  rejectedQuantity: Numeric;
  damagedQuantity: Numeric;
  unitRate: Numeric;
  lineValue: Numeric;
  batchNumber: string | null;
  serialNumbers: string[] | null;
  manufacturingDate: string | null;
  expiryDate: string | null;
  remarks: string | null;
}

export interface Grn {
  id: string;
  grnNumber: string;
  grnDate: string;
  supplierId: string;
  purchaseOrderId: string;
  warehouseId: string;
  receivedById: string | null;
  vehicleNumber: string | null;
  deliveryNoteNumber: string | null;
  supplierInvoiceNumber: string | null;
  remarks: string | null;
  status: GrnStatus;
  postedAt: string | null;
  totalReceivedQuantity: Numeric;
  totalAcceptedQuantity: Numeric;
  totalValue: Numeric;
  createdAt: string;
  items: GrnItem[];
}

export interface GrnListRow {
  id: string;
  grnNumber: string;
  grnDate: string;
  supplierId: string;
  supplierName: string;
  purchaseOrderId: string;
  poNumber: string;
  warehouseId: string;
  warehouseName: string;
  status: GrnStatus;
  totalReceivedQuantity: Numeric;
  totalAcceptedQuantity: Numeric;
  totalValue: Numeric;
  postedAt: string | null;
  createdAt: string;
}

export interface ReturnableLine {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  acceptedQuantity: Numeric;
  returnedQuantity: Numeric;
  unitRate: Numeric;
  batchNumber: string | null;
  returnableQuantity: number;
}

export interface ReturnableLinesResponse {
  grn: { id: string; grnNumber: string; supplierId: string; warehouseId: string; status: GrnStatus };
  lines: ReturnableLine[];
}

export interface PurchaseReturnItem {
  id: string;
  lineNumber: number;
  grnItemId: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: Numeric;
  unitRate: Numeric;
  lineValue: Numeric;
  batchNumber: string | null;
  reason: ReturnReason | null;
  remarks: string | null;
}

export interface PurchaseReturn {
  id: string;
  returnNumber: string;
  returnDate: string;
  supplierId: string;
  grnId: string;
  purchaseOrderId: string;
  warehouseId: string;
  reason: ReturnReason;
  remarks: string | null;
  status: PurchaseReturnStatus;
  postedAt: string | null;
  totalQuantity: Numeric;
  totalValue: Numeric;
  createdAt: string;
  items: PurchaseReturnItem[];
}

export interface PurchaseReturnListRow {
  id: string;
  returnNumber: string;
  returnDate: string;
  supplierId: string;
  supplierName: string;
  grnId: string;
  grnNumber: string;
  warehouseId: string;
  warehouseName: string;
  reason: ReturnReason;
  status: PurchaseReturnStatus;
  totalQuantity: Numeric;
  totalValue: Numeric;
  postedAt: string | null;
  createdAt: string;
}

export interface StockBalanceRow {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  reorderLevel: Numeric;
  warehouseId: string;
  warehouseName: string;
  quantity: Numeric;
  reservedQuantity: Numeric;
  inTransitQuantity: Numeric;
  avgUnitCost: Numeric;
  stockValue: Numeric;
  lastMovementAt: string | null;
}

export interface StockLedgerRow {
  id: string;
  txnDate: string;
  txnType: StockTxnType;
  productId: string;
  productName: string;
  sku: string;
  warehouseId: string;
  warehouseName: string;
  batchNumber: string | null;
  serialNumber: string | null;
  openingQuantity: Numeric;
  inQuantity: Numeric;
  outQuantity: Numeric;
  balanceQuantity: Numeric;
  unitCost: Numeric;
  balanceUnitCost: Numeric;
  stockValue: Numeric;
  referenceType: string;
  referenceNumber: string | null;
  createdAt: string;
}
