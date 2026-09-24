import { z } from 'zod';
import { termLineSchema } from './quotation.schema';

export const TERMS_SET_KINDS = ['STANDARD', 'SPECIAL'] as const;
export type TermsSetKind = (typeof TERMS_SET_KINDS)[number];

/**
 * A reusable Terms & Conditions set. STANDARD carries the numbered clause
 * list, SPECIAL the label:value block — one shape rather than two tables,
 * since both are "named, ordered, reusable wording for a document type".
 */
export const createTermsSetSchema = z
  .object({
    kind: z.enum(TERMS_SET_KINDS),
    documentType: z.string().min(1, 'Select which document this applies to').max(40),
    name: z.string().min(1, 'Name is required').max(150),
    description: z.string().max(2000).optional(),
    clauses: z.array(z.string().max(2000)).max(60, 'Too many clauses').default([]),
    terms: z.array(termLineSchema).max(40, 'Too many terms').default([]),
    isDefault: z.boolean().default(false),
    isActive: z.boolean().default(true),
    sortOrder: z.number().int().min(0).default(0),
  })
  .refine((v) => (v.kind === 'STANDARD' ? v.clauses.length > 0 : true), {
    message: 'A standard set needs at least one clause',
    path: ['clauses'],
  })
  .refine((v) => (v.kind === 'SPECIAL' ? v.terms.length > 0 : true), {
    message: 'A special set needs at least one term',
    path: ['terms'],
  });
export type CreateTermsSetInput = z.infer<typeof createTermsSetSchema>;

export const updateTermsSetSchema = z.object({
  name: z.string().min(1).max(150).optional(),
  description: z.string().max(2000).optional(),
  clauses: z.array(z.string().max(2000)).max(60).optional(),
  terms: z.array(termLineSchema).max(40).optional(),
  isDefault: z.boolean().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});
export type UpdateTermsSetInput = z.infer<typeof updateTermsSetSchema>;

export const termsSetListQuerySchema = z.object({
  kind: z.enum(TERMS_SET_KINDS).optional(),
  documentType: z.string().max(40).optional(),
  isActive: z.coerce.boolean().optional(),
  search: z.string().max(255).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(50),
});
export type TermsSetListQuery = z.infer<typeof termsSetListQuerySchema>;
