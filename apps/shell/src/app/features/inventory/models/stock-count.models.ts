import type { CountStatus } from '@pon/shared';
import type { Numeric, Warehouse } from '../../purchase/models/purchase.models';

export interface StockCountItem {
  id: string;
  lineNumber: number;
  productId: string;
  productName: string;
  sku: string;
  /** Frozen when the sheet was opened — this is the number the count is measured against. */
  systemQuantity: Numeric;
  /** Null until the line is counted; a counted zero is a different thing. */
  countedQuantity: Numeric | null;
  varianceQuantity: Numeric | null;
  unitCost: Numeric;
  varianceValue: Numeric | null;
  batchNumber: string | null;
  remarks: string | null;
}

export interface StockCount {
  id: string;
  countNumber: string;
  countDate: string;
  warehouseId: string;
  remarks: string | null;
  status: CountStatus;
  frozenAt: string | null;
  approvedAt: string | null;
  approvalComments: string | null;
  completedAt: string | null;
  adjustmentId: string | null;
  totalLines: number;
  countedLines: number;
  varianceLines: number;
  varianceValue: Numeric;
  createdAt: string;
  items: StockCountItem[];
  warehouse: Warehouse | null;
  /** Present on the approve response — the adjustments generated from the variances. */
  adjustmentIds?: string[];
}

export interface StockCountListRow {
  id: string;
  countNumber: string;
  countDate: string;
  warehouseId: string;
  warehouseName: string;
  status: CountStatus;
  totalLines: number;
  countedLines: number;
  varianceLines: number;
  varianceValue: Numeric;
  frozenAt: string | null;
  adjustmentId: string | null;
  createdAt: string;
}
