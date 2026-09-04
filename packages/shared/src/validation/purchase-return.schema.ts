import { z } from 'zod';
import { PURCHASE_RETURN_STATUSES, RETURN_REASONS } from '../constants/purchase';

export const purchaseReturnItemSchema = z.object({
  /** The GRN line being returned against — bounds the returnable quantity. */
  grnItemId: z.string().uuid(),
  productId: z.string().uuid(),
  quantity: z.number().positive('Return quantity must be greater than 0'),
  unitRate: z.number().min(0, 'Rate cannot be negative'),
  batchNumber: z.string().max(50).optional(),
  reason: z.enum(RETURN_REASONS).optional(),
  remarks: z.string().max(500).optional(),
});
export type PurchaseReturnItemInput = z.infer<typeof purchaseReturnItemSchema>;

export const createPurchaseReturnSchema = z.object({
  grnId: z.string().uuid('Select a goods receipt'),
  returnDate: z.string().min(1, 'Return date is required'),
  reason: z.enum(RETURN_REASONS),
  remarks: z.string().max(2000).optional(),
  items: z.array(purchaseReturnItemSchema).min(1, 'Add at least one line to return'),
});
export type CreatePurchaseReturnInput = z.infer<typeof createPurchaseReturnSchema>;

export const purchaseReturnListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(PURCHASE_RETURN_STATUSES).optional(),
  supplierId: z.string().uuid().optional(),
  grnId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['returnNumber', 'returnDate', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type PurchaseReturnListQuery = z.infer<typeof purchaseReturnListQuerySchema>;
