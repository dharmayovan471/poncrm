import { z } from 'zod';
import { DELIVERY_STATUSES } from '../constants/sales';

export const deliveryItemSchema = z.object({
  saleOrderItemId: z.string().uuid(),
  productId: z.string().uuid(),
  deliveredQuantity: z.number().positive('Delivered quantity must be greater than 0'),
  unitRate: z.number().min(0, 'Rate cannot be negative'),
  batchNumber: z.string().max(50).optional(),
  serialNumbers: z.array(z.string().max(100)).optional(),
  remarks: z.string().max(500).optional(),
});
export type DeliveryItemInput = z.infer<typeof deliveryItemSchema>;

export const createDeliverySchema = z.object({
  saleOrderId: z.string().uuid('Select a sale order'),
  deliveryDate: z.string().min(1, 'Delivery date is required'),
  warehouseId: z.string().uuid('Select a dispatching warehouse'),
  /** Setup-Master classification only — optional. */
  deliveryTypeId: z.string().uuid().optional(),
  transporterId: z.string().uuid().optional(),
  vehicleId: z.string().uuid().optional(),
  driverId: z.string().uuid().optional(),
  trackingNumber: z.string().max(50).optional(),
  /** The transporter's own consignment reference, distinct from our tracking number. */
  docketNumber: z.string().max(50).optional(),
  /** Statutory e-way bill for this consignment. */
  ewayBillNumber: z.string().max(30).optional(),
  /** QC sign-off for this dispatch — recorded per consignment, since a part-shipped order has one report per delivery. */
  qcReportDate: z.string().optional(),
  qcVerifiedBy: z.string().max(150).optional(),
  shippingAddress: z.string().max(1000).optional(),
  receivedByName: z.string().max(150).optional(),
  remarks: z.string().max(2000).optional(),
  items: z.array(deliveryItemSchema).min(1, 'Add at least one delivered line'),
});
export type CreateDeliveryInput = z.infer<typeof createDeliverySchema>;

export const deliveryListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(DELIVERY_STATUSES).optional(),
  saleOrderId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['deliveryNumber', 'deliveryDate', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type DeliveryListQuery = z.infer<typeof deliveryListQuerySchema>;
