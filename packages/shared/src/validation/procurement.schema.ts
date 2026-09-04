import { z } from 'zod';
import {
  APPROVAL_DECISIONS,
  QUOTATION_STATUSES,
  REQUISITION_PRIORITIES,
  REQUISITION_STATUSES,
  RFQ_STATUSES,
} from '../constants/purchase';

/* ---------------------------- Requisition ---------------------------- */

export const requisitionItemSchema = z.object({
  productId: z.string().uuid('Select a product'),
  description: z.string().max(500).optional(),
  requestedQuantity: z.number().positive('Quantity must be greater than 0'),
  uomId: z.string().uuid().optional(),
  requiredDate: z.string().optional(),
  /** Indicative only — the binding price comes from a quotation or the PO. */
  estimatedRate: z.number().min(0, 'Rate cannot be negative').default(0),
});
export type RequisitionItemInput = z.infer<typeof requisitionItemSchema>;

export const createRequisitionSchema = z.object({
  prDate: z.string().min(1, 'Requisition date is required'),
  /** Setup-Master classification only — optional. */
  requestTypeId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  requiredDate: z.string().optional(),
  priority: z.enum(REQUISITION_PRIORITIES).default('NORMAL'),
  remarks: z.string().max(2000).optional(),
  items: z.array(requisitionItemSchema).min(1, 'Add at least one line item'),
});
export type CreateRequisitionInput = z.infer<typeof createRequisitionSchema>;

export const updateRequisitionSchema = createRequisitionSchema.partial();
export type UpdateRequisitionInput = z.infer<typeof updateRequisitionSchema>;

export const decideRequisitionSchema = z.object({
  decision: z.enum(APPROVAL_DECISIONS),
  comments: z.string().max(2000).optional(),
});
export type DecideRequisitionInput = z.infer<typeof decideRequisitionSchema>;

export const requisitionListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(REQUISITION_STATUSES).optional(),
  priority: z.enum(REQUISITION_PRIORITIES).optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['prNumber', 'prDate', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type RequisitionListQuery = z.infer<typeof requisitionListQuerySchema>;

/* -------------------------------- RFQ -------------------------------- */

export const rfqItemSchema = z.object({
  productId: z.string().uuid('Select a product'),
  description: z.string().max(500).optional(),
  requestedQuantity: z.number().positive('Quantity must be greater than 0'),
  uomId: z.string().uuid().optional(),
});
export type RfqItemInput = z.infer<typeof rfqItemSchema>;

export const createRfqSchema = z.object({
  rfqDate: z.string().min(1, 'RFQ date is required'),
  purchaseRequisitionId: z.string().uuid().optional(),
  requiredDate: z.string().optional(),
  currency: z.string().length(3, 'Use a 3-letter currency code').default('INR'),
  terms: z.string().max(2000).optional(),
  remarks: z.string().max(2000).optional(),
  items: z.array(rfqItemSchema).min(1, 'Add at least one line item'),
  /** The suppliers being asked to quote. Comparison needs at least two to be meaningful. */
  supplierIds: z.array(z.string().uuid()).min(1, 'Select at least one supplier'),
});
export type CreateRfqInput = z.infer<typeof createRfqSchema>;

export const updateRfqSchema = createRfqSchema.partial();
export type UpdateRfqInput = z.infer<typeof updateRfqSchema>;

export const rfqListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(RFQ_STATUSES).optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['rfqNumber', 'rfqDate', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type RfqListQuery = z.infer<typeof rfqListQuerySchema>;

/* -------------------------- Supplier Quotation ------------------------ */

/**
 * As on a purchase order, the client sends only the pricing INPUTS. Every
 * total is derived server-side and any client-supplied total is discarded.
 */
export const quotationItemSchema = z.object({
  productId: z.string().uuid('Select a product'),
  description: z.string().max(500).optional(),
  quantity: z.number().positive('Quantity must be greater than 0'),
  uomId: z.string().uuid().optional(),
  unitRate: z.number().min(0, 'Rate cannot be negative'),
  discountPercent: z.number().min(0).max(100, 'Discount cannot exceed 100%').default(0),
  taxPercent: z.number().min(0).max(100, 'Tax cannot exceed 100%').default(0),
  freight: z.number().min(0, 'Freight cannot be negative').default(0),
});
export type QuotationItemInput = z.infer<typeof quotationItemSchema>;

export const createQuotationSchema = z.object({
  supplierId: z.string().uuid('Select a supplier'),
  rfqId: z.string().uuid().optional(),
  quotationDate: z.string().min(1, 'Quotation date is required'),
  supplierReference: z.string().max(50).optional(),
  validUntil: z.string().optional(),
  currency: z.string().length(3, 'Use a 3-letter currency code').default('INR'),
  paymentTerms: z.string().max(50).optional(),
  deliveryTerms: z.string().max(255).optional(),
  deliveryDays: z.number().int().min(0, 'Delivery days cannot be negative').optional(),
  otherCharges: z.number().min(0, 'Other charges cannot be negative').default(0),
  remarks: z.string().max(2000).optional(),
  items: z.array(quotationItemSchema).min(1, 'Add at least one line item'),
});
export type CreateQuotationInput = z.infer<typeof createQuotationSchema>;

export const updateQuotationSchema = createQuotationSchema.partial();
export type UpdateQuotationInput = z.infer<typeof updateQuotationSchema>;

export const quotationListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(QUOTATION_STATUSES).optional(),
  supplierId: z.string().uuid().optional(),
  rfqId: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['quotationNumber', 'quotationDate', 'grandTotal', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type QuotationListQuery = z.infer<typeof quotationListQuerySchema>;

/** Turning the chosen quotation into an order. */
export const convertQuotationSchema = z.object({
  warehouseId: z.string().uuid('Select a delivery warehouse'),
  poDate: z.string().min(1, 'PO date is required'),
  expectedDeliveryDate: z.string().optional(),
  remarks: z.string().max(2000).optional(),
});
export type ConvertQuotationInput = z.infer<typeof convertQuotationSchema>;