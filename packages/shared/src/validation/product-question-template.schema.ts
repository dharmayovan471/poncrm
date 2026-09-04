import { z } from 'zod';

/** Exactly one parent — a template applies to a Product Type (generic) or one specific Product, never both, never neither. */
function exactlyOneTemplateParent(v: { productTypeId?: string; productId?: string }) {
  return [v.productTypeId, v.productId].filter(Boolean).length === 1;
}

const templateFields = z.object({
  productTypeId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
  templateName: z.string().min(1, 'Template name is required').max(150),
  description: z.string().max(2000).optional(),
  isActive: z.boolean().default(true),
});

export const createProductQuestionTemplateSchema = templateFields.refine(exactlyOneTemplateParent, {
  message: 'A template applies to exactly one product type or one specific product',
  path: ['productTypeId'],
});
export type CreateProductQuestionTemplateInput = z.infer<typeof createProductQuestionTemplateSchema>;

/** Both parents immutable after creation — its questions were authored for that parent; re-parenting would orphan them. */
export const updateProductQuestionTemplateSchema = templateFields.omit({ productTypeId: true, productId: true }).partial();
export type UpdateProductQuestionTemplateInput = z.infer<typeof updateProductQuestionTemplateSchema>;

export const productQuestionTemplateListQuerySchema = z.object({
  productTypeId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
  appliesTo: z.enum(['PRODUCT_TYPE', 'PRODUCT']).optional(),
  search: z.string().max(255).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['templateName', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type ProductQuestionTemplateListQuery = z.infer<typeof productQuestionTemplateListQuerySchema>;
