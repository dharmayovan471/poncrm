import { z } from 'zod';
import { PRODUCT_TYPES } from '../constants/purchase';
import { EMPLOYMENT_BEHAVIOURS } from './employee.schema';

/** Base field shape, kept separate so the update schema can be derived without the cross-field refinements. */
const productFields = z.object({
    productCode: z.string().min(1, 'Product code is required').max(30),
    sku: z.string().min(1, 'SKU is required').max(50),
    productName: z.string().min(1, 'Product name is required').max(200),
    productCategoryId: z.string().uuid().optional(),
    subCategoryId: z.string().uuid().optional(),
    brandId: z.string().uuid().optional(),
    /** Setup-Master classification only — optional. */
    modelId: z.string().uuid().optional(),
    /** CRM classification (Software/Hardware/AMC/...) — drives Question Template resolution. Distinct from `productType` below. */
    crmProductTypeId: z.string().uuid().optional(),
    productType: z.enum(PRODUCT_TYPES).default('GOODS'),
    description: z.string().max(2000).optional(),

    // Units. Purchase and sales may be transacted in different units.
    uomId: z.string().uuid().optional(),
    purchaseUomId: z.string().uuid().optional(),
    salesUomId: z.string().uuid().optional(),
    conversionFactor: z.number().positive('Conversion factor must be greater than 0').default(1),

    taxGroupId: z.string().uuid().optional(),
    hsnSacCode: z.string().max(20).optional(),
    barcode: z.string().max(50).optional(),
    /** Manufacturer Part Number — the maker's catalogue number, searchable from Lead and Opportunity. */
    mpnNumber: z.string().max(100).optional(),
    imageUrl: z.string().max(500).url('Invalid image URL').optional().or(z.literal('')),

    minimumStock: z.number().min(0, 'Minimum stock cannot be negative').default(0),
    maximumStock: z.number().min(0, 'Maximum stock cannot be negative').optional(),
    reorderLevel: z.number().min(0, 'Reorder level cannot be negative').default(0),
    reorderQuantity: z.number().min(0, 'Reorder quantity cannot be negative').default(0),

    standardPurchasePrice: z.number().min(0, 'Price cannot be negative').default(0),
    standardSellingPrice: z.number().min(0, 'Price cannot be negative').default(0),
    costPrice: z.number().min(0, 'Price cannot be negative').default(0),
    minimumSellingPrice: z.number().min(0, 'Price cannot be negative').optional(),
    maximumSellingPrice: z.number().min(0, 'Price cannot be negative').optional(),

    batchEnabled: z.boolean().default(false),
    serialEnabled: z.boolean().default(false),
    expiryEnabled: z.boolean().default(false),
  isActive: z.boolean().default(true),

    // Where this product is usable — independent flags, a product can be any combination.
    isCrmProduct: z.boolean().default(true),
    isPurchaseItem: z.boolean().default(true),
    isInventoryItem: z.boolean().default(true),
});

export const createProductSchema = productFields
  .refine((v) => v.maximumStock === undefined || v.maximumStock >= v.minimumStock, {
    message: 'Maximum stock must be greater than or equal to minimum stock',
    path: ['maximumStock'],
  })
  // Expiry is meaningless without a batch to carry the date.
  .refine((v) => !v.expiryEnabled || v.batchEnabled, {
    message: 'Expiry tracking requires batch tracking to be enabled',
    path: ['expiryEnabled'],
  })
  .refine((v) => v.minimumSellingPrice === undefined || v.maximumSellingPrice === undefined || v.maximumSellingPrice >= v.minimumSellingPrice, {
    message: 'Maximum selling price must be greater than or equal to minimum selling price',
    path: ['maximumSellingPrice'],
  });
export type CreateProductInput = z.infer<typeof createProductSchema>;

/**
 * Partial-by-field. The cross-field rules above are intentionally not reapplied:
 * a PATCH may legitimately send only one side of a pair, so those invariants are
 * re-checked in the service against the merged row instead.
 */
export const updateProductSchema = productFields.partial();
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const productListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  productCategoryId: z.string().uuid().optional(),
  brandId: z.string().uuid().optional(),
  productType: z.enum(PRODUCT_TYPES).optional(),
  isActive: z.coerce.boolean().optional(),
  /** Restrict to products usable in CRM contexts (Lead/Opportunity product selection). */
  crmOnly: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  // 200, matching every other "load active rows for a dropdown" master-list
  // schema in this app (e.g. crmMasterListQuerySchema) — the Lead/Opportunity
  // Products tab, Lead List and Lead Create all request pageSize 200.
  pageSize: z.coerce.number().int().positive().max(200).default(20),
  sortBy: z.enum(['productName', 'productCode', 'sku', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type ProductListQuery = z.infer<typeof productListQuerySchema>;

/** Simple lookup masters (category, sub-category, brand, UOM, tax group) share one shape. */
export const createLookupSchema = z.object({
  code: z.string().min(1, 'Code is required').max(30),
  name: z.string().min(1, 'Name is required').max(150),
  description: z.string().max(500).optional(),
  parentId: z.string().uuid().optional(),
  /** Tax groups only. */
  ratePercent: z.number().min(0).max(100).optional(),
  isActive: z.boolean().default(true),
  /** "system"-shape masters only (the Setup Master registry's CRM-style tables) — ignored for "plain"-shape ones. */
  sortOrder: z.number().int().default(0).optional(),
  /**
   * Employment statuses only. The label is the tenant's to choose; this is what
   * the application branches on. Without it there is no way to mark a status as
   * EXITED, and a paid settlement would leave the employee on the payroll.
   */
  behaviour: z.enum(EMPLOYMENT_BEHAVIOURS).optional(),
});
export type CreateLookupInput = z.infer<typeof createLookupSchema>;

export const updateLookupSchema = createLookupSchema.partial();
export type UpdateLookupInput = z.infer<typeof updateLookupSchema>;
