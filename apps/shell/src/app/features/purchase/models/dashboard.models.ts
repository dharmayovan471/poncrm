import type { PoStatus, StockTxnType } from '@pon/shared';

export interface PurchaseSummary {
  totalPurchase: number;
  currentMonthPurchase: number;
  pendingApprovalOrders: number;
  approvedOrders: number;
  awaitingReceiptOrders: number;
  purchaseReturnValue: number;
  purchaseReturnCount: number;
  activeSuppliers: number;
  committedOrderCount: number;
  /** Unpaid balance across live purchase invoices — real accounts payable. */
  supplierOutstanding: number;
  supplierOverdue: number;
  outstandingInvoiceCount: number;
}

export interface MonthValuePoint {
  month: string;
  value: number;
  orders?: number;
  returns?: number;
}

export interface NamedValue {
  name: string;
  value: number;
}

export interface PurchaseDashboardData {
  summary: PurchaseSummary;
  trend: MonthValuePoint[];
  bySupplier: Array<{ supplierId: string; supplierName: string; value: number; orders: number }>;
  byCategory: Array<{ categoryId: string | null; categoryName: string; value: number }>;
  byProduct: Array<{ productId: string; productName: string; sku: string; quantity: number; value: number }>;
  byWarehouse: Array<{ warehouseId: string; warehouseName: string; value: number; orders: number }>;
  returnTrend: MonthValuePoint[];
  statusBreakdown: Array<{ status: PoStatus; count: number }>;
  recentGrns: Array<{ id: string; grnNumber: string; grnDate: string; supplierName: string; totalValue: string }>;
}

export interface StockSummary {
  totalStockValue: number;
  totalQuantityOnHand: number;
  activeProducts: number;
  lowStockCount: number;
  outOfStockCount: number;
  /** Should always be 0 — a non-zero value means the negative-stock guard was bypassed. */
  negativeStockCount: number;
  warehouseCount: number;
}

export interface MovementPoint {
  month: string;
  inQuantity: number;
  outQuantity: number;
}

export interface MovementRankRow {
  productId: string;
  productName: string;
  sku: string;
  moved: number;
  movements: number;
}

export interface StockDashboardData {
  summary: StockSummary;
  byWarehouse: Array<{ warehouseId: string; warehouseName: string; value: number; quantity: number }>;
  byCategory: Array<{ categoryId: string | null; categoryName: string; value: number }>;
  movementTrend: MovementPoint[];
  movementByType: Array<{ txnType: StockTxnType; inQuantity: number; outQuantity: number; movements: number }>;
  ranking: { fastMoving: MovementRankRow[]; slowMoving: MovementRankRow[] };
  lowStock: Array<{
    productId: string;
    productName: string;
    sku: string;
    warehouseName: string;
    quantity: number;
    reorderLevel: number;
    reorderQuantity: number;
  }>;
}