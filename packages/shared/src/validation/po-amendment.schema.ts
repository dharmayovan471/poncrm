import { z } from 'zod';
import { purchaseOrderItemSchema } from './purchase-order.schema';

export const AMENDMENT_CHANGE_TYPES = ['ADDED', 'REMOVED', 'MODIFIED'] as const;
export type AmendmentChangeType = (typeof AMENDMENT_CHANGE_TYPES)[number];

export const AMENDMENT_SCOPES = ['HEADER', 'ITEM'] as const;
export type AmendmentScope = (typeof AMENDMENT_SCOPES)[number];

/**
 * Amending an approved order. A reason is mandatory — an amendment changes a
 * commitment already made to a supplier, so "why" is part of the record rather
 * than an optional note.
 */
export const amendPurchaseOrderSchema = z.object({
  reason: z.string().min(1, 'A reason for the amendment is required').max(2000),

  poDate: z.string().optional(),
  supplierContact: z.string().max(150).optional(),
  billingAddress: z.string().max(1000).optional(),
  shippingAddress: z.string().max(1000).optional(),
  warehouseId: z.string().uuid().optional(),
  buyerId: z.string().uuid().optional(),
  paymentTerms: z.string().max(50).optional(),
  deliveryTerms: z.string().max(255).optional(),
  expectedDeliveryDate: z.string().optional(),
  otherCharges: z.number().min(0, 'Other charges cannot be negative').optional(),
  remarks: z.string().max(2000).optional(),

  /**
   * The complete replacement line set. Omit to amend header fields only.
   * The supplier is deliberately not amendable — a different supplier is a
   * different order, not a revision of this one.
   */
  items: z.array(purchaseOrderItemSchema).min(1, 'A purchase order needs at least one line item').optional(),
});
export type AmendPurchaseOrderInput = z.infer<typeof amendPurchaseOrderSchema>;
