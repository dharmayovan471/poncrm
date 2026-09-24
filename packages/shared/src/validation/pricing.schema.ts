import { z } from 'zod';

/**
 * A date-only string, the shape the `date` columns on the pricing tables hold.
 * Empty string is accepted and treated as "no bound" so a cleared date input
 * clears the bound rather than failing validation.
 */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date')
  .optional()
  .or(z.literal(''));

/**
 * A window is only valid if it does not end before it starts. Shared by price
 * lists and customer special prices, both of which carry the same pair, so the
 * rule cannot drift between them.
 */
function refineWindow<T extends { validFrom?: string; validTo?: string }>(schema: z.ZodType<T>) {
  return schema.refine((v) => !v.validFrom || !v.validTo || v.validFrom <= v.validTo, {
    message: 'Valid-to must be on or after valid-from',
    path: ['validTo'],
  });
}

// ---------------------------------------------------------------------------
// Price lists
// ---------------------------------------------------------------------------

const priceListFields = z.object({
  code: z.string().min(1, 'Code is required').max(30),
  name: z.string().min(1, 'Name is required').max(150),
  description: z.string().max(2000).optional(),
  currencyId: z.string().uuid().optional(),
  validFrom: isoDate,
  validTo: isoDate,
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const createPriceListSchema = refineWindow(priceListFields);
export type CreatePriceListInput = z.infer<typeof createPriceListSchema>;

export const updatePriceListSchema = refineWindow(priceListFields.partial());
export type UpdatePriceListInput = z.infer<typeof updatePriceListSchema>;

export const priceListListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  isActive: z.coerce.boolean().optional(),
  /** Lists whose window contains this date — how a user asks "what applies today?". */
  validOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(25),
});
export type PriceListListQuery = z.infer<typeof priceListListQuerySchema>;

// ---------------------------------------------------------------------------
// Price list items
// ---------------------------------------------------------------------------

const priceListItemFields = z.object({
  productId: z.string().uuid('Select a product'),
  unitPrice: z.number().min(0, 'Price cannot be negative').max(99999999999.99),
  /**
   * The quantity this rate applies from. 0 is the base slab; a row of 100 is
   * the rate from 100 units upward.
   */
  minQuantity: z.number().min(0, 'Quantity cannot be negative').default(0),
  discountPercent: z.number().min(0).max(100, 'Discount cannot exceed 100%').default(0),
});

export const createPriceListItemSchema = priceListItemFields;
export type CreatePriceListItemInput = z.infer<typeof createPriceListItemSchema>;

export const updatePriceListItemSchema = priceListItemFields.partial();
export type UpdatePriceListItemInput = z.infer<typeof updatePriceListItemSchema>;

/**
 * Bulk replace of a list's rates — what the items grid submits after a user
 * has edited several rows. Sent whole so the server can apply it in one
 * transaction rather than the client firing a request per row and leaving the
 * list half-updated if one fails.
 */
export const savePriceListItemsSchema = z.object({
  items: z.array(createPriceListItemSchema).max(2000, 'Too many rows to save at once'),
});
export type SavePriceListItemsInput = z.infer<typeof savePriceListItemsSchema>;

export const priceListItemListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(500).default(100),
});
export type PriceListItemListQuery = z.infer<typeof priceListItemListQuerySchema>;

// ---------------------------------------------------------------------------
// Customer special prices
// ---------------------------------------------------------------------------

const customerSpecialPriceFields = z.object({
  customerId: z.string().uuid('Select a customer'),
  productId: z.string().uuid('Select a product'),
  unitPrice: z.number().min(0, 'Price cannot be negative').max(99999999999.99),
  minQuantity: z.number().min(0, 'Quantity cannot be negative').default(0),
  validFrom: isoDate,
  validTo: isoDate,
  reference: z.string().max(150).optional(),
  isActive: z.boolean().default(true),
});

export const createCustomerSpecialPriceSchema = refineWindow(customerSpecialPriceFields);
export type CreateCustomerSpecialPriceInput = z.infer<typeof createCustomerSpecialPriceSchema>;

/** The customer and product are fixed on update — changing either is a different agreement, so it is a delete plus a create. */
export const updateCustomerSpecialPriceSchema = refineWindow(
  customerSpecialPriceFields.omit({ customerId: true, productId: true }).partial(),
);
export type UpdateCustomerSpecialPriceInput = z.infer<typeof updateCustomerSpecialPriceSchema>;

export const customerSpecialPriceListQuerySchema = z.object({
  customerId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
  search: z.string().max(255).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(25),
});
export type CustomerSpecialPriceListQuery = z.infer<typeof customerSpecialPriceListQuerySchema>;
