import type { AdjustmentReason, AdjustmentStatus, AdjustmentType, TransferStatus } from '@pon/shared';
import type { Numeric, Warehouse } from '../../purchase/models/purchase.models';

export interface AdjustmentItem {
  id: string;
  lineNumber: number;
  productId: string;
  productName: string;
  sku: string;
  /** Balance snapshot when the line was drafted, so the variance is visible. */
  systemQuantity: Numeric;
  physicalQuantity: Numeric | null;
  adjustmentQuantity: Numeric;
  unitCost: Numeric;
  lineValue: Numeric;
  batchNumber: string | null;
  remarks: string | null;
}

export interface StockAdjustment {
  id: string;
  adjustmentNumber: string;
  adjustmentDate: string;
  warehouseId: string;
  adjustmentType: AdjustmentType;
  reason: AdjustmentReason;
  remarks: string | null;
  status: AdjustmentStatus;
  approvedAt: string | null;
  approvalComments: string | null;
  postedAt: string | null;
  totalQuantity: Numeric;
  totalValue: Numeric;
  createdAt: string;
  items: AdjustmentItem[];
  warehouse: Warehouse | null;
}

export interface AdjustmentListRow {
  id: string;
  adjustmentNumber: string;
  adjustmentDate: string;
  warehouseId: string;
  warehouseName: string;
  adjustmentType: AdjustmentType;
  reason: AdjustmentReason;
  status: AdjustmentStatus;
  totalQuantity: Numeric;
  totalValue: Numeric;
  postedAt: string | null;
  createdAt: string;
}

export interface TransferItem {
  id: string;
  lineNumber: number;
  productId: string;
  productName: string;
  sku: string;
  quantity: Numeric;
  dispatchedQuantity: Numeric;
  receivedQuantity: Numeric;
  unitCost: Numeric;
  batchNumber: string | null;
  remarks: string | null;
  /** Still to leave the source. */
  pendingDispatch: number;
  /** Left the source but not yet arrived — belongs to neither on-hand balance. */
  inTransit: number;
  /** Set once the pick task on this line has been confirmed. */
  sourceBinId: string | null;
  sourceBinCode: string | null;
  /** Set once the putaway task on this line has been confirmed. */
  destinationBinId: string | null;
  destinationBinCode: string | null;
}

export interface StockTransfer {
  id: string;
  transferNumber: string;
  transferDate: string;
  sourceWarehouseId: string;
  sourceWarehouseName: string;
  destinationWarehouseId: string;
  destinationWarehouseName: string;
  remarks: string | null;
  status: TransferStatus;
  approvedAt: string | null;
  dispatchedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  items: TransferItem[];
}

export interface TransferListRow {
  id: string;
  transferNumber: string;
  transferDate: string;
  sourceWarehouseId: string;
  sourceWarehouseName: string;
  destinationWarehouseId: string;
  destinationWarehouseName: string;
  status: TransferStatus;
  dispatchedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface OpeningStockItem {
  id: string;
  lineNumber: number;
  productId: string;
  productName: string;
  sku: string;
  quantity: Numeric;
  unitCost: Numeric;
  totalValue: Numeric;
  batchNumber: string | null;
}

export interface OpeningStock {
  id: string;
  openingNumber: string;
  openingDate: string;
  financialYear: string | null;
  warehouseId: string;
  remarks: string | null;
  status: AdjustmentStatus;
  postedAt: string | null;
  totalQuantity: Numeric;
  totalValue: Numeric;
  createdAt: string;
  items: OpeningStockItem[];
  warehouse: Warehouse | null;
}

export interface OpeningStockListRow {
  id: string;
  openingNumber: string;
  openingDate: string;
  financialYear: string | null;
  warehouseId: string;
  warehouseName: string;
  status: AdjustmentStatus;
  totalQuantity: Numeric;
  totalValue: Numeric;
  postedAt: string | null;
  createdAt: string;
}
