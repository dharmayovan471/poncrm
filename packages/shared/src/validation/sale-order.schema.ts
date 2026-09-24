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

/** A Bill-To / Ship-To block as printed on the order. */
export const partyBlockSchema = z.object({
  name: z.string().min(1, 'Party name is required').max(255),
  address: z.string().max(1000).default(''),
  gstNumber: z.string().max(20).optional(),
  pocName: z.string().max(150).optional(),
  contactNumber: z.string().max(30).optional(),
  email: z.string().max(255).optional(),
});
export type PartyBlockInput = z.infer<typeof partyBlockSchema>;

/**
 * The contractual/commercial fields that appear on a printed sale order but
 * drive no calculation — customer PO references, compliance flags, schedule
 * wording. Shared by create and update so the two cannot drift.
 */
const saleOrderDocumentFields = {
  billToParty: partyBlockSchema.optional(),
  shipToParty: partyBlockSchema.optional(),
  customerPoNumber: z.string().max(100).optional(),
  customerPoDate: z.string().optional(),
  enquiryNumber: z.string().max(100).optional(),
  enquiryDate: z.string().optional(),
  amendmentReference: z.string().max(100).optional(),
  deliveryTypeId: z.string().uuid().optional(),
  poScheduleDate: z.string().max(200).optional(),
  commitmentDate: z.string().optional(),
  deliveryTerm: z.string().max(200).optional(),
  pbgPsdRequired: z.boolean().default(false),
  ldApplicable: z.boolean().default(false),
  rmClearanceRequired: z.boolean().default(false),
  pdiRequired: z.boolean().default(false),
  faiRequired: z.boolean().default(false),
  warrantyTerms: z.string().max(200).optional(),
  drawingApprovalDate: z.string().optional(),
  swoNumber: z.string().max(100).optional(),
  swoScheduleDate: z.string().optional(),
  pwoNumber: z.string().max(100).optional(),
  pwoScheduleDate: z.string().optional(),
  dapNumber: z.string().max(100).optional(),
  /** Freight as a percent of the goods subtotal; the server derives the amount into `shippingCharge`. */
  freightPercent: z.number().min(0).max(100).optional(),
  freightTaxPercent: z.number().min(0).max(100).optional(),
  proformaInvoiceNumber: z.string().max(100).optional(),
  proformaInvoiceDate: z.string().optional(),
  checkedBy: z.string().uuid().optional(),
};

export const createSaleOrderSchema = z
  .object({
    ...saleOrderDocumentFields,
    orderDate: z.string().min(1, 'Order date is required'),
    expectedDeliveryDate: z.string().optional(),
    customerId: z.string().uuid('Select a customer'),
    divisionId: z.string().uuid().optional(),
    contactId: z.string().uuid().optional(),
    sourceQuotationId: z.string().uuid().optional(),
    sourceOpportunityId: z.string().uuid().optional(),
    /**
     * Every enquiry this order fulfils. Several separate enquiries from one
     * customer are routinely shipped together, and the single
     * `sourceOpportunityId` above cannot express that — it is kept in step
     * with the first entry here. All of them must belong to the order's own
     * customer, which the server enforces.
     */
    sourceOpportunityIds: z.array(z.string().uuid()).max(50, 'Too many enquiries linked to one order').optional(),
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
  ...saleOrderDocumentFields,
  pbgPsdRequired: z.boolean().optional(),
  ldApplicable: z.boolean().optional(),
  rmClearanceRequired: z.boolean().optional(),
  pdiRequired: z.boolean().optional(),
  faiRequired: z.boolean().optional(),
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

export const saleOrderListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(SALE_ORDER_STATUSES).optional(),
  customerId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  sourceOpportunityId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['orderNumber', 'orderDate', 'grandTotal', 'status', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type SaleOrderListQuery = z.infer<typeof saleOrderListQuerySchema>;
