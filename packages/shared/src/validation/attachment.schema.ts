import { z } from 'zod';

export const ATTACHMENT_SCOPES = ['COMMON', 'PRODUCT', 'QUESTION_ANSWER'] as const;
export type AttachmentScope = (typeof ATTACHMENT_SCOPES)[number];

/**
 * Which parent fields are required together with `scope`. Validated in the
 * service against the actual multipart form fields (Zod can't parse
 * `multipart/form-data` bodies the way it parses JSON) — this schema
 * documents the shape and is reused for the metadata half of the request.
 */
export const attachmentUploadMetaSchema = z
  .object({
    scope: z.enum(ATTACHMENT_SCOPES),
    leadId: z.string().uuid().optional(),
    opportunityId: z.string().uuid().optional(),
    productRequirementId: z.string().uuid().optional(),
    answerId: z.string().uuid().optional(),
  })
  .refine((v) => (v.scope !== 'COMMON' ? true : [v.leadId, v.opportunityId].filter(Boolean).length === 1), {
    message: 'A common attachment needs exactly one of leadId or opportunityId',
    path: ['leadId'],
  })
  .refine((v) => (v.scope === 'COMMON' ? true : !!v.productRequirementId), {
    message: 'A product or question-answer attachment needs a productRequirementId',
    path: ['productRequirementId'],
  })
  .refine((v) => (v.scope !== 'QUESTION_ANSWER' ? true : !!v.answerId), {
    message: 'A question-answer attachment needs an answerId',
    path: ['answerId'],
  });
export type AttachmentUploadMeta = z.infer<typeof attachmentUploadMetaSchema>;

export const attachmentListQuerySchema = z.object({
  scope: z.enum(ATTACHMENT_SCOPES).optional(),
  leadId: z.string().uuid().optional(),
  opportunityId: z.string().uuid().optional(),
  productRequirementId: z.string().uuid().optional(),
  answerId: z.string().uuid().optional(),
});
export type AttachmentListQuery = z.infer<typeof attachmentListQuerySchema>;
