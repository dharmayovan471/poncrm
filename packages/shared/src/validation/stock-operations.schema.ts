import { z } from 'zod';
import {
  ADJUSTMENT_REASONS,
  ADJUSTMENT_STATUSES,
  ADJUSTMENT_TYPES,
  TRANSFER_STATUSES,
} from '../constants/stock-operations';
import { APPROVAL_DECISIONS } from '../constants/purchase';

/* ------------------------- Stock Adjustment ------------------------- */

export const adjustmentItemSchema = z.object({
  productId: z.string().uuid('Select a product'),
  /** What was counted. Optional — a straight increase/decrease need not be a count. */
  physicalQuantity: z.number().min(0, 'Physical quantity cannot be negative').optional(),
  adjustmentQuantity: z.number().positive('Adjustment quantity must be greater than 0'),
  batchNumber: z.string().max(50).optional(),
  remarks: z.string().max(500).optional(),
});
export type AdjustmentItemInput = z.infer<typeof adjustmentItemSchema>;

export const createAdjustmentSchema = z.object({
  adjustmentDate: z.string().min(1, 'Adjustment date is required'),
  warehouseId: z.string().uuid('Select a warehouse'),
  adjustmentType: z.enum(ADJUSTMENT_TYPES),
  reason: z.enum(ADJUSTMENT_REASONS),
  remarks: z.string().max(2000).optional(),
  items: z.array(adjustmentItemSchema).min(1, 'Add at least one line'),
});
export type CreateAdjustmentInput = z.infer<typeof createAdjustmentSchema>;

export const updateAdjustmentSchema = createAdjustmentSchema.partial();
export type UpdateAdjustmentInput = z.infer<typeof updateAdjustmentSchema>;

export const decideAdjustmentSchema = z.object({
  decision: z.enum(APPROVAL_DECISIONS),
  comments: z.string().max(2000).optional(),
});
export type DecideAdjustmentInput = z.infer<typeof decideAdjustmentSchema>;

export const adjustmentListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(ADJUSTMENT_STATUSES).optional(),
  adjustmentType: z.enum(ADJUSTMENT_TYPES).optional(),
  warehouseId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['adjustmentNumber', 'adjustmentDate', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type AdjustmentListQuery = z.infer<typeof adjustmentListQuerySchema>;

/* -------------------------- Stock Transfer -------------------------- */

export const transferItemSchema = z.object({
  productId: z.string().uuid('Select a product'),
  quantity: z.number().positive('Quantity must be greater than 0'),
  batchNumber: z.string().max(50).optional(),
  remarks: z.string().max(500).optional(),
  /** Set only when the source/destination warehouse has bin tracking enabled. */
  sourceBinId: z.string().uuid().optional(),
  destinationBinId: z.string().uuid().optional(),
});
export type TransferItemInput = z.infer<typeof transferItemSchema>;

export const createTransferSchema = z
  .object({
    transferDate: z.string().min(1, 'Transfer date is required'),
    sourceWarehouseId: z.string().uuid('Select a source warehouse'),
    destinationWarehouseId: z.string().uuid('Select a destination warehouse'),
    remarks: z.string().max(2000).optional(),
    items: z.array(transferItemSchema).min(1, 'Add at least one line'),
  })
  // Moving stock to where it already is would write two pointless ledger rows.
  .refine((v) => v.sourceWarehouseId !== v.destinationWarehouseId, {
    message: 'Source and destination warehouses must be different',
    path: ['destinationWarehouseId'],
  });
export type CreateTransferInput = z.infer<typeof createTransferSchema>;

export const dispatchTransferItemSchema = z.object({
  transferItemId: z.string().uuid(),
  dispatchQuantity: z.number().min(0, 'Dispatch quantity cannot be negative'),
  sourceBinId: z.string().uuid().optional(),
});

export const dispatchTransferSchema = z.object({
  dispatchDate: z.string().min(1, 'Dispatch date is required'),
  items: z.array(dispatchTransferItemSchema).min(1, 'Nothing to dispatch'),
});
export type DispatchTransferInput = z.infer<typeof dispatchTransferSchema>;

export const receiveTransferItemSchema = z.object({
  transferItemId: z.string().uuid(),
  receiveQuantity: z.number().min(0, 'Receive quantity cannot be negative'),
  destinationBinId: z.string().uuid().optional(),
});

export const receiveTransferSchema = z.object({
  receiptDate: z.string().min(1, 'Receipt date is required'),
  items: z.array(receiveTransferItemSchema).min(1, 'Nothing to receive'),
});
export type ReceiveTransferInput = z.infer<typeof receiveTransferSchema>;

export const transferListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(TRANSFER_STATUSES).optional(),
  sourceWarehouseId: z.string().uuid().optional(),
  destinationWarehouseId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['transferNumber', 'transferDate', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type TransferListQuery = z.infer<typeof transferListQuerySchema>;

/* --------------------------- Opening Stock -------------------------- */

export const openingStockItemSchema = z.object({
  productId: z.string().uuid('Select a product'),
  quantity: z.number().positive('Quantity must be greater than 0'),
  unitCost: z.number().min(0, 'Unit cost cannot be negative'),
  batchNumber: z.string().max(50).optional(),
});
export type OpeningStockItemInput = z.infer<typeof openingStockItemSchema>;

export const createOpeningStockSchema = z.object({
  openingDate: z.string().min(1, 'Opening date is required'),
  financialYear: z.string().max(20).optional(),
  warehouseId: z.string().uuid('Select a warehouse'),
  remarks: z.string().max(2000).optional(),
  items: z.array(openingStockItemSchema).min(1, 'Add at least one line'),
});
export type CreateOpeningStockInput = z.infer<typeof createOpeningStockSchema>;

export const updateOpeningStockSchema = createOpeningStockSchema.partial();
export type UpdateOpeningStockInput = z.infer<typeof updateOpeningStockSchema>;

export const openingStockListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(ADJUSTMENT_STATUSES).optional(),
  warehouseId: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['openingNumber', 'openingDate', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type OpeningStockListQuery = z.infer<typeof openingStockListQuerySchema>;
