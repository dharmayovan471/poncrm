import { z } from 'zod';
import { APPROVAL_DECISIONS, PO_STATUSES } from '../constants/purchase';

/**
 * Note on money: the client sends only the *inputs* to pricing (quantity,
 * rate, discount %, tax %, freight). Line and header totals are deliberately
 * NOT part of this schema — the server derives them in
 * recalculatePurchaseOrderTotals() and any client-supplied total is ignored.
 */
export const purchaseOrderItemSchema = z.object({
  productId: z.string().uuid('Select a product'),
  description: z.string().max(500).optional(),
  quantity: z.number().positive('Quantity must be greater than 0'),
  uomId: z.string().uuid().optional(),
  unitRate: z.number().min(0, 'Rate cannot be negative'),
  discountPercent: z.number().min(0).max(100, 'Discount cannot exceed 100%').default(0),
  taxPercent: z.number().min(0).max(100, 'Tax cannot exceed 100%').default(0),
  freight: z.number().min(0, 'Freight cannot be negative').default(0),
});
export type PurchaseOrderItemInput = z.infer<typeof purchaseOrderItemSchema>;

export const createPurchaseOrderSchema = z.object({
  supplierId: z.string().uuid('Select a supplier'),
  poDate: z.string().min(1, 'PO date is required'),
  supplierContact: z.string().max(150).optional(),
  billingAddress: z.string().max(1000).optional(),
  shippingAddress: z.string().max(1000).optional(),
  branchId: z.string().uuid().optional(),
  warehouseId: z.string().uuid('Select a delivery warehouse'),
  buyerId: z.string().uuid().optional(),
  currency: z.string().length(3, 'Use a 3-letter currency code').default('INR'),
  paymentTerms: z.string().max(50).optional(),
  deliveryTerms: z.string().max(255).optional(),
  expectedDeliveryDate: z.string().optional(),
  otherCharges: z.number().min(0, 'Other charges cannot be negative').default(0),
  remarks: z.string().max(2000).optional(),
  items: z.array(purchaseOrderItemSchema).min(1, 'Add at least one line item'),
});
export type CreatePurchaseOrderInput = z.infer<typeof createPurchaseOrderSchema>;

export const updatePurchaseOrderSchema = createPurchaseOrderSchema.partial();
export type UpdatePurchaseOrderInput = z.infer<typeof updatePurchaseOrderSchema>;

export const approvePurchaseOrderSchema = z.object({
  decision: z.enum(APPROVAL_DECISIONS),
  comments: z.string().max(2000).optional(),
});
export type ApprovePurchaseOrderInput = z.infer<typeof approvePurchaseOrderSchema>;

export const cancelPurchaseOrderSchema = z.object({
  reason: z.string().min(1, 'A cancellation reason is required').max(500),
});
export type CancelPurchaseOrderInput = z.infer<typeof cancelPurchaseOrderSchema>;

export const purchaseOrderListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(PO_STATUSES).optional(),
  supplierId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['poNumber', 'poDate', 'grandTotal', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type PurchaseOrderListQuery = z.infer<typeof purchaseOrderListQuerySchema>;
