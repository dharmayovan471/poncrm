import { z } from 'zod';
import { APPROVAL_DECISIONS } from '../constants/purchase';
import { SALE_ORDER_STATUSES } from '../constants/sales';

/**
 * Note on money: the client sends only the *inputs* to pricing. Line and
 * header totals are deliberately NOT part of this schema — the server
 * derives them in recalculateSaleOrderTotals() and any client-supplied total
 * is ignored, rejected and audit-logged as a potential tampering signal if it
 * disagrees with the server's own recomputation.
 */
export const saleOrderItemSchema = z.object({
  productId: z.string().uuid('Select a product'),
  description: z.string().max(500).optional(),
  /** Overrides the header's fulfillment warehouse for this line only. */
  warehouseId: z.string().uuid().optional(),
  quantity: z.number().positive('Quantity must be greater than 0'),
  uomId: z.string().uuid().optional(),
  unitRate: z.number().min(0, 'Rate cannot be negative'),
  discountPercent: z.number().min(0).max(100, 'Discount cannot exceed 100%').default(0),
  taxGroupId: z.string().uuid().optional(),
  taxPercent: z.number().min(0).max(100, 'Tax cannot exceed 100%').default(0),
});
export type SaleOrderItemInput = z.infer<typeof saleOrderItemSchema>;

export const createSaleOrderSchema = z
  .object({
    orderDate: z.string().min(1, 'Order date is required'),
    expectedDeliveryDate: z.string().optional(),
    customerId: z.string().uuid('Select a customer'),
    divisionId: z.string().uuid().optional(),
    contactId: z.string().uuid().optional(),
    sourceQuotationId: z.string().uuid().optional(),
    sourceOpportunityId: z.string().uuid().optional(),
    /** Setup-Master classification only — optional. */
    orderTypeId: z.string().uuid().optional(),
    salesTeamId: z.string().uuid().optional(),
    territoryId: z.string().uuid().optional(),
    currencyId: z.string().uuid().optional(),
    paymentTermId: z.string().uuid().optional(),
    warehouseId: z.string().uuid('Select a fulfillment warehouse'),
    billingAddress: z.string().max(1000).optional(),
    shippingAddress: z.string().max(1000).optional(),
    orderDiscountPercent: z.number().min(0).max(100, 'Discount cannot exceed 100%').default(0),
    shippingCharge: z.number().min(0, 'Shipping charge cannot be negative').default(0),
    otherCharges: z.number().min(0, 'Other charges cannot be negative').default(0),
    allowBackorder: z.boolean().default(false),
    remarks: z.string().max(2000).optional(),
    items: z.array(saleOrderItemSchema).min(1, 'Add at least one line item'),
  })
  .refine((v) => !v.expectedDeliveryDate || v.expectedDeliveryDate >= v.orderDate, {
    message: 'Expected delivery date cannot be before the order date',
    path: ['expectedDeliveryDate'],
  });
export type CreateSaleOrderInput = z.infer<typeof createSaleOrderSchema>;

export const updateSaleOrderSchema = z.object({
  orderDate: z.string().min(1).optional(),
  expectedDeliveryDate: z.string().optional(),
  customerId: z.string().uuid().optional(),
  divisionId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),
  orderTypeId: z.string().uuid().optional(),
  salesTeamId: z.string().uuid().optional(),
  territoryId: z.string().uuid().optional(),
  currencyId: z.string().uuid().optional(),
  paymentTermId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  billingAddress: z.string().max(1000).optional(),
  shippingAddress: z.string().max(1000).optional(),
  orderDiscountPercent: z.number().min(0).max(100).optional(),
  shippingCharge: z.number().min(0).optional(),
  otherCharges: z.number().min(0).optional(),
  allowBackorder: z.boolean().optional(),
  remarks: z.string().max(2000).optional(),
  items: z.array(saleOrderItemSchema).min(1, 'Add at least one line item').optional(),
});
export type UpdateSaleOrderInput = z.infer<typeof updateSaleOrderSchema>;

export const approveSaleOrderSchema = z.object({
  decision: z.enum(APPROVAL_DECISIONS),
  comments: z.string().max(2000).optional(),
});
export type ApproveSaleOrderInput = z.infer<typeof approveSaleOrderSchema>;

export const cancelSaleOrderSchema = z.object({
  reason: z.string().min(1, 'A cancellation reason is required').max(500),
});
export type CancelSaleOrderInput = z.infer<typeof cancelSaleOrderSchema>;

export const dispatchSaleOrderItemSchema = z.object({
  saleOrderItemId: z.string().uuid(),
  dispatchQuantity: z.number().min(0, 'Dispatch quantity cannot be negative'),
  /** Required only when the source warehouse has bin tracking enabled — otherwise the pick task carries no bin at all. */
  binId: z.string().uuid().optional(),
});

export const dispatchSaleOrderSchema = z.object({
  dispatchDate: z.string().min(1, 'Dispatch date is required'),
  items: z.array(dispatchSaleOrderItemSchema).min(1, 'Nothing to dispatch'),
});
export type DispatchSaleOrderInput = z.infer<typeof dispatchSaleOrderSchema>;

export const saleOrderListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(SALE_ORDER_STATUSES).optional(),
  customerId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['orderNumber', 'orderDate', 'grandTotal', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type SaleOrderListQuery = z.infer<typeof saleOrderListQuerySchema>;
