import { z } from 'zod';
import { GRN_STATUSES } from '../constants/purchase';

export const grnItemSchema = z
  .object({
    purchaseOrderItemId: z.string().uuid(),
    productId: z.string().uuid(),
    receivedQuantity: z.number().positive('Received quantity must be greater than 0'),
    acceptedQuantity: z.number().min(0, 'Accepted quantity cannot be negative'),
    rejectedQuantity: z.number().min(0, 'Rejected quantity cannot be negative').default(0),
    damagedQuantity: z.number().min(0, 'Damaged quantity cannot be negative').default(0),
    unitRate: z.number().min(0, 'Rate cannot be negative'),
    // Held for the batch/serial phase — accepted and stored, not yet enforced.
    batchNumber: z.string().max(50).optional(),
    serialNumbers: z.array(z.string().max(100)).optional(),
    manufacturingDate: z.string().optional(),
    expiryDate: z.string().optional(),
    remarks: z.string().max(500).optional(),
  })
  // Spec §12: the three dispositions must account for exactly what arrived.
  .refine((v) => v.acceptedQuantity + v.rejectedQuantity + v.damagedQuantity === v.receivedQuantity, {
    message: 'Accepted + rejected + damaged must equal the received quantity',
    path: ['acceptedQuantity'],
  })
  .refine((v) => !v.expiryDate || !v.manufacturingDate || v.expiryDate >= v.manufacturingDate, {
    message: 'Expiry date cannot be before the manufacturing date',
    path: ['expiryDate'],
  });
export type GrnItemInput = z.infer<typeof grnItemSchema>;

export const createGrnSchema = z.object({
  purchaseOrderId: z.string().uuid('Select a purchase order'),
  grnDate: z.string().min(1, 'GRN date is required'),
  warehouseId: z.string().uuid('Select a receiving warehouse'),
  /** Setup-Master classification only — optional. */
  grnTypeId: z.string().uuid().optional(),
  receivedById: z.string().uuid().optional(),
  vehicleNumber: z.string().max(30).optional(),
  deliveryNoteNumber: z.string().max(50).optional(),
  supplierInvoiceNumber: z.string().max(50).optional(),
  remarks: z.string().max(2000).optional(),
  items: z.array(grnItemSchema).min(1, 'Add at least one received line'),
});
export type CreateGrnInput = z.infer<typeof createGrnSchema>;

export const grnListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(GRN_STATUSES).optional(),
  purchaseOrderId: z.string().uuid().optional(),
  supplierId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['grnNumber', 'grnDate', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type GrnListQuery = z.infer<typeof grnListQuerySchema>;

export const stockQuerySchema = z.object({
  search: z.string().max(255).optional(),
  productId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  /** Restricts to rows at or below the product's reorder level. */
  lowStockOnly: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['productName', 'quantity', 'stockValue']).default('productName'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
});
export type StockQuery = z.infer<typeof stockQuerySchema>;

export const stockLedgerQuerySchema = z.object({
  productId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(50),
});
export type StockLedgerQuery = z.infer<typeof stockLedgerQuerySchema>;
