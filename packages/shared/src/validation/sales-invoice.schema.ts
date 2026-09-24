import { z } from 'zod';
import { PAYMENT_METHODS } from '../constants/purchase';
import { SALES_INVOICE_STATUSES } from '../constants/sales';

/**
 * Note on money: the client sends only the pricing inputs. Line and header
 * totals are derived server-side by recalculateSalesTotals() — the same
 * function Quotation and Sale Order already share, never a second
 * implementation.
 */
export const salesInvoiceItemSchema = z.object({
  productId: z.string().uuid('Select a product'),
  description: z.string().max(500).optional(),
  quantity: z.number().positive('Quantity must be greater than 0'),
  uomId: z.string().uuid().optional(),
  unitRate: z.number().min(0, 'Rate cannot be negative'),
  discountPercent: z.number().min(0).max(100, 'Discount cannot exceed 100%').default(0),
  taxGroupId: z.string().uuid().optional(),
  taxPercent: z.number().min(0).max(100, 'Tax cannot exceed 100%').default(0),
});
export type SalesInvoiceItemInput = z.infer<typeof salesInvoiceItemSchema>;

export const createSalesInvoiceSchema = z.object({
  saleOrderId: z.string().uuid('Select a sale order'),
  /** Set to bill a specific delivery — the server rejects a second invoice against the same one. */
  deliveryId: z.string().uuid().optional(),
  invoiceDate: z.string().min(1, 'Invoice date is required'),
  dueDate: z.string().optional(),
  orderDiscountPercent: z.number().min(0).max(100, 'Discount cannot exceed 100%').default(0),
  shippingCharge: z.number().min(0, 'Shipping charge cannot be negative').default(0),
  otherCharges: z.number().min(0, 'Other charges cannot be negative').default(0),
  notes: z.string().max(2000).optional(),
  items: z.array(salesInvoiceItemSchema).min(1, 'Add at least one line item'),
});
export type CreateSalesInvoiceInput = z.infer<typeof createSalesInvoiceSchema>;

export const recordSalesPaymentSchema = z.object({
  paymentDate: z.string().min(1, 'Payment date is required'),
  amount: z.number().positive('Payment amount must be greater than 0'),
  method: z.enum(PAYMENT_METHODS).default('BANK_TRANSFER'),
  referenceNumber: z.string().max(60).optional(),
  remarks: z.string().max(500).optional(),
});
export type RecordSalesPaymentInput = z.infer<typeof recordSalesPaymentSchema>;

export const cancelSalesInvoiceSchema = z.object({
  reason: z.string().min(1, 'A cancellation reason is required').max(500),
});
export type CancelSalesInvoiceInput = z.infer<typeof cancelSalesInvoiceSchema>;

export const salesInvoiceListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(SALES_INVOICE_STATUSES).optional(),
  customerId: z.string().uuid().optional(),
  saleOrderId: z.string().uuid().optional(),
  /** Restricts to invoices with a balance still owed. */
  outstandingOnly: z.coerce.boolean().optional(),
  /** Restricts to invoices past their due date and not fully paid. */
  overdueOnly: z.coerce.boolean().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['invoiceNumber', 'invoiceDate', 'dueDate', 'invoiceTotal', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type SalesInvoiceListQuery = z.infer<typeof salesInvoiceListQuerySchema>;
