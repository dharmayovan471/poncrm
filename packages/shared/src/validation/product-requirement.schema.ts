import { z } from 'zod';

export const FEASIBILITY_STATUSES = [
  'NOT_STARTED',
  'IN_REVIEW',
  'INFO_REQUIRED',
  'FEASIBLE',
  'PARTIALLY_FEASIBLE',
  'NOT_FEASIBLE',
  'APPROVED',
] as const;
export type FeasibilityStatus = (typeof FEASIBILITY_STATUSES)[number];

/** Exactly one parent — a product requirement belongs to a Lead or an Opportunity, never both, never neither. */
function exactlyOneParent(v: { leadId?: string; opportunityId?: string }) {
  return [v.leadId, v.opportunityId].filter(Boolean).length === 1;
}

/** At least one target — a line may name just a Product Type (product not yet known) or a specific Product (or both), but never neither. */
function atLeastOneTarget(v: { productTypeId?: string; productId?: string }) {
  return Boolean(v.productTypeId || v.productId);
}

export const createProductRequirementSchema = z
  .object({
    leadId: z.string().uuid().optional(),
    opportunityId: z.string().uuid().optional(),
    productTypeId: z.string().uuid().optional(),
    productId: z.string().uuid().optional(),
    quantity: z.number().positive('Quantity must be greater than 0').optional(),
    estimatedUnitPrice: z.number().min(0, 'Price cannot be negative').optional(),
    uomId: z.string().uuid().optional(),
    /** Per-line "what does the customer need this for" — kept short and specific, not a general remarks field. */
    description: z.string().max(500, 'Description cannot exceed 500 characters').optional(),
    requirementDate: z.string().optional(),
    remarks: z.string().max(2000).optional(),
  })
  .refine(exactlyOneParent, { message: 'A product requirement belongs to exactly one lead or opportunity', path: ['leadId'] })
  .refine(atLeastOneTarget, { message: 'Select a product type, a product, or both', path: ['productTypeId'] });
export type CreateProductRequirementInput = z.infer<typeof createProductRequirementSchema>;

export const updateProductRequirementSchema = z.object({
  productTypeId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
  quantity: z.number().positive('Quantity must be greater than 0').optional(),
  estimatedUnitPrice: z.number().min(0, 'Price cannot be negative').optional(),
  uomId: z.string().uuid().optional(),
  description: z.string().max(2000).optional(),
  requirementDate: z.string().optional(),
  remarks: z.string().max(2000).optional(),
});
export type UpdateProductRequirementInput = z.infer<typeof updateProductRequirementSchema>;

/**
 * One answer's value, shaped per question type. The service re-validates the
 * value against the question's *actual* stored type — this shape only
 * describes what the wire format looks like, since a client claiming a
 * question is TEXT when it's really NUMBER must not be trusted.
 */
export const answerValueSchema = z.union([
  z.string().max(4000),
  z.number(),
  z.boolean(),
  z.array(z.string()).max(50),
  z.null(),
]);

export const saveAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().uuid(),
        value: answerValueSchema,
      }),
    )
    .min(1, 'Nothing to save'),
});
export type SaveAnswersInput = z.infer<typeof saveAnswersSchema>;

export const setFeasibilitySchema = z.object({
  feasibilityStatus: z.enum(FEASIBILITY_STATUSES),
  feasibilityNotes: z.string().max(2000).optional(),
});
export type SetFeasibilityInput = z.infer<typeof setFeasibilitySchema>;
