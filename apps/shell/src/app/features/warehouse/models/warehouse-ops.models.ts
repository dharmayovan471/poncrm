export interface WarehouseTaskRow {
  id: string;
  warehouseId: string;
  warehouseName: string;
  sourceDocType: string;
  sourceDocNumber: string;
  productId: string;
  productName: string;
  sku: string;
  suggestedBinId: string | null;
  actualBinId: string | null;
  strategyUsed: string | null;
  status: 'PENDING' | 'PARTIAL' | 'COMPLETED';
  createdAt: string;
  completedAt: string | null;
}

export interface PutawayTaskRow extends WarehouseTaskRow {
  quantity: string;
  qcRequired: boolean;
}

export interface PickTaskRow extends WarehouseTaskRow {
  requestedQuantity: string;
  pickedQuantity: string;
  shortPicked: boolean;
  batchNumber: string | null;
}

export interface WarehouseDashboardData {
  businessType: 'TRADING' | 'MANUFACTURING' | 'BOTH';
  kpis: {
    totalWarehouses: number;
    totalBins: number;
    capacityUtilizationPercent: number;
    pendingPutawayTasks: number;
    pendingPickingTasks: number;
    pendingStockTransfers: number;
    openCycleCounts: number;
    qcHoldQuantity: number;
  };
  warehouseUtilization: Array<{
    warehouseId: string;
    warehouseName: string;
    warehouseType: string;
    totalBins: number;
    occupiedBins: number;
    utilizationPercent: number;
  }>;
  stockByWarehouseType: Array<{ warehouseType: string; stockValue: number }>;
  pendingPutawayQueue: Array<{ id: string; warehouseId: string; sourceDocNumber: string; createdAt: string }>;
  pendingPickQueue: Array<{ id: string; warehouseId: string; sourceDocNumber: string; createdAt: string }>;
  recentActivity: Array<{ id: string; kind: string; warehouseId: string; docNumber: string; at: string | null }>;
  slowMovingThresholdDays: number;
  slowMovingStock: Array<{
    binId: string;
    locationCode: string;
    warehouseId: string;
    productId: string;
    productName: string;
    quantity: number;
    lastMovedAt: string;
  }>;
}

export interface UserWarehouseScope {
  warehouseAccessMode: 'ALL' | 'SPECIFIC';
  warehouseIds: string[];
}
