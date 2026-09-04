import { z } from 'zod';
import { INVOICE_STATUSES, PAYMENT_METHODS } from '../constants/purchase';

/**
 * As everywhere else, the client sends only pricing INPUTS. Every tax
 * component and total is derived server-side — including the CGST/SGST vs
 * IGST split, which depends on the supplier's state versus the company's and
 * must never be decided by the browser.
 */
export const invoiceItemSchema = z.object({
  productId: z.string().uuid('Select a product'),
  description: z.string().max(500).optional(),
  hsnSacCode: z.string().max(20).optional(),
  quantity: z.number().positive('Quantity must be greater than 0'),
  uomId: z.string().uuid().optional(),
  unitRate: z.number().min(0, 'Rate cannot be negative'),
  discountPercent: z.number().min(0).max(100, 'Discount cannot exceed 100%').default(0),
  taxPercent: z.number().min(0).max(100, 'Tax cannot exceed 100%').default(0),
  cessPercent: z.number().min(0).max(100, 'Cess cannot exceed 100%').default(0),
});
export type InvoiceItemInput = z.infer<typeof invoiceItemSchema>;

export const createInvoiceSchema = z.object({
  supplierId: z.string().uuid('Select a supplier'),
  supplierInvoiceNumber: z.string().max(50).optional(),
  invoiceDate: z.string().min(1, 'Invoice date is required'),
  dueDate: z.string().optional(),
  purchaseOrderId: z.string().uuid().optional(),
  grnId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  /** Setup-Master classification only — optional. */
  invoiceTypeId: z.string().uuid().optional(),
  currency: z.string().length(3, 'Use a 3-letter currency code').default('INR'),
  paymentTerms: z.string().max(50).optional(),
  creditDays: z.number().int().min(0, 'Credit days cannot be negative').optional(),
  placeOfSupply: z.string().max(100).optional(),
  freightAmount: z.number().min(0, 'Freight cannot be negative').default(0),
  otherCharges: z.number().min(0, 'Other charges cannot be negative').default(0),
  notes: z.string().max(2000).optional(),
  items: z.array(invoiceItemSchema).min(1, 'Add at least one line item'),
});
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;

export const updateInvoiceSchema = createInvoiceSchema.partial();
export type UpdateInvoiceInput = z.infer<typeof updateInvoiceSchema>;

export const recordPaymentSchema = z.object({
  paymentDate: z.string().min(1, 'Payment date is required'),
  amount: z.number().positive('Payment amount must be greater than 0'),
  method: z.enum(PAYMENT_METHODS).default('BANK_TRANSFER'),
  referenceNumber: z.string().max(60).optional(),
  remarks: z.string().max(500).optional(),
});
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

export const cancelInvoiceSchema = z.object({
  reason: z.string().min(1, 'A cancellation reason is required').max(500),
});
export type CancelInvoiceInput = z.infer<typeof cancelInvoiceSchema>;

export const invoiceListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
  supplierId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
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
export type InvoiceListQuery = z.infer<typeof invoiceListQuerySchema>;