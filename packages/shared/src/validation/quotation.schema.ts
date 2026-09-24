import { z } from 'zod';
import { SALES_QUOTATION_STATUSES } from '../constants/sales';

/**
 * Named with a `salesQuotation`/`SalesQuotation` prefix throughout this file
 * — Purchase's procurement.schema.ts already exports `quotationItemSchema`/
 * `createQuotationSchema`/etc. for Supplier Quotations, and reusing those
 * names here would shadow one or the other on the shared package's flat
 * export surface.
 *
 * Note on money: the client sends only the *inputs* to pricing (quantity,
 * rate, discount %, tax %). Line and header totals are deliberately NOT part
 * of this schema — the server derives them in recalculateQuotationTotals()
 * and any client-supplied total is ignored. Same discipline as
 * purchase-order.schema.ts's purchaseOrderItemSchema.
 */
export const salesQuotationItemSchema = z.object({
  productId: z.string().uuid('Select a product'),
  description: z.string().max(500).optional(),
  quantity: z.number().positive('Quantity must be greater than 0'),
  uomId: z.string().uuid().optional(),
  unitRate: z.number().min(0, 'Rate cannot be negative'),
  discountPercent: z.number().min(0).max(100, 'Discount cannot exceed 100%').default(0),
  taxGroupId: z.string().uuid().optional(),
  taxPercent: z.number().min(0).max(100, 'Tax cannot exceed 100%').default(0),
});
export type SalesQuotationItemInput = z.infer<typeof salesQuotationItemSchema>;

/** One "M.O.Q. : 150 Nos" line in the SPECIAL TERMS block. */
export const termLineSchema = z.object({
  label: z.string().min(1, 'Term label is required').max(100),
  value: z.string().max(500).default(''),
});
export type TermLineInput = z.infer<typeof termLineSchema>;

/** One entry in the printed "Queries to be addressed to" footer. */
export const queryContactSchema = z.object({
  name: z.string().min(1, 'Contact name is required').max(150),
  mobile: z.string().max(30).optional(),
  email: z.string().max(255).optional(),
});
export type QueryContactInput = z.infer<typeof queryContactSchema>;

/**
 * Everything printed on a quotation that drives no calculation — the heading,
 * references, covering note and the two terms blocks. Shared by create and
 * update so the two cannot drift.
 */
const quotationDocumentFields = {
  documentTitle: z.string().max(100).optional(),
  enquiryNumber: z.string().max(100).optional(),
  customerReference: z.string().max(100).optional(),
  validityDays: z.number().int().min(0).max(3650).optional(),
  introNote: z.string().max(4000).optional(),
  footerNote: z.string().max(2000).optional(),
  specialTerms: z.array(termLineSchema).max(40, 'Too many special terms').optional(),
  standardTerms: z.array(z.string().max(2000)).max(60, 'Too many standard terms').optional(),
  queryContacts: z.array(queryContactSchema).max(10, 'Too many query contacts').optional(),
  checkedBy: z.string().uuid().optional(),
};

export const createSalesQuotationSchema = z
  .object({
    ...quotationDocumentFields,
    quotationDate: z.string().min(1, 'Quotation date is required'),
    validUntil: z.string().optional(),
    customerId: z.string().uuid('Select a customer'),
    divisionId: z.string().uuid().optional(),
    contactId: z.string().uuid().optional(),
    opportunityId: z.string().uuid().optional(),
    /** Setup-Master classification only — optional. */
    quotationTypeId: z.string().uuid().optional(),
    salesTeamId: z.string().uuid().optional(),
    territoryId: z.string().uuid().optional(),
    currencyId: z.string().uuid().optional(),
    paymentTermId: z.string().uuid().optional(),
    orderDiscountPercent: z.number().min(0).max(100, 'Discount cannot exceed 100%').default(0),
    shippingCharge: z.number().min(0, 'Shipping charge cannot be negative').default(0),
    otherCharges: z.number().min(0, 'Other charges cannot be negative').default(0),
    remarks: z.string().max(2000).optional(),
    items: z.array(salesQuotationItemSchema).min(1, 'Add at least one line item'),
  })
  .refine((v) => !v.validUntil || v.validUntil >= v.quotationDate, {
    message: 'Valid-until date cannot be before the quotation date',
    path: ['validUntil'],
  });
export type CreateSalesQuotationInput = z.infer<typeof createSalesQuotationSchema>;

export const updateSalesQuotationSchema = z.object({
  ...quotationDocumentFields,
  quotationDate: z.string().min(1).optional(),
  validUntil: z.string().optional(),
  customerId: z.string().uuid().optional(),
  divisionId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),
  opportunityId: z.string().uuid().optional(),
  quotationTypeId: z.string().uuid().optional(),
  salesTeamId: z.string().uuid().optional(),
  territoryId: z.string().uuid().optional(),
  currencyId: z.string().uuid().optional(),
  paymentTermId: z.string().uuid().optional(),
  orderDiscountPercent: z.number().min(0).max(100).optional(),
  shippingCharge: z.number().min(0).optional(),
  otherCharges: z.number().min(0).optional(),
  remarks: z.string().max(2000).optional(),
  items: z.array(salesQuotationItemSchema).min(1, 'Add at least one line item').optional(),
});
export type UpdateSalesQuotationInput = z.infer<typeof updateSalesQuotationSchema>;

export const decideSalesQuotationSchema = z.object({
  status: z.enum(['SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED']),
});
export type DecideSalesQuotationInput = z.infer<typeof decideSalesQuotationSchema>;

/**
 * A quotation has no fulfillment warehouse or backorder policy of its own —
 * those only exist once it becomes an order, so the conversion action is
 * where they're first supplied.
 */
export const convertSalesQuotationSchema = z
  .object({
    orderDate: z.string().min(1, 'Order date is required'),
    expectedDeliveryDate: z.string().optional(),
    warehouseId: z.string().uuid('Select a fulfillment warehouse'),
    allowBackorder: z.boolean().default(false),
  })
  .refine((v) => !v.expectedDeliveryDate || v.expectedDeliveryDate >= v.orderDate, {
    message: 'Expected delivery date cannot be before the order date',
    path: ['expectedDeliveryDate'],
  });
export type ConvertSalesQuotationInput = z.infer<typeof convertSalesQuotationSchema>;

export const salesQuotationListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(SALES_QUOTATION_STATUSES).optional(),
  customerId: z.string().uuid().optional(),
  opportunityId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['quotationNumber', 'quotationDate', 'grandTotal', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type SalesQuotationListQuery = z.infer<typeof salesQuotationListQuerySchema>;
