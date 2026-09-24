import { z } from 'zod';
import {
  TEMPLATE_ALIGNMENTS,
  TEMPLATE_CONDITION_OPERATORS,
  TEMPLATE_DOCUMENT_TYPES,
  TEMPLATE_ORIENTATIONS,
  TEMPLATE_PAGE_SIZES,
  TEMPLATE_SECTION_KINDS,
  TEMPLATE_STATUSES,
} from '../constants/document-template';

export const templateConditionSchema = z.object({
  field: z.string().min(1).max(60),
  operator: z.enum(TEMPLATE_CONDITION_OPERATORS),
  value: z.union([z.string().max(200), z.number(), z.null()]).optional(),
});

export const templateFieldRefSchema = z.object({
  token: z.string().min(1).max(60),
  label: z.string().max(120).optional(),
  visibleWhen: templateConditionSchema.nullish(),
});

export const templateTableColumnSchema = z.object({
  token: z.string().min(1).max(60),
  label: z.string().max(120).optional(),
  width: z.number().min(1).max(100).optional(),
  align: z.enum(TEMPLATE_ALIGNMENTS).optional(),
  visibleWhen: templateConditionSchema.nullish(),
});

export const templateSectionSchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.enum(TEMPLATE_SECTION_KINDS),
  title: z.string().max(150),
  enabled: z.boolean(),
  align: z.enum(TEMPLATE_ALIGNMENTS),
  spacing: z.number().min(0).max(60),
  visibleWhen: templateConditionSchema.nullish(),
  fields: z.array(templateFieldRefSchema).max(40).optional(),
  columns: z.array(templateTableColumnSchema).max(20).optional(),
  body: z.string().max(4000).optional(),
});

export const templateDefinitionSchema = z.object({
  page: z.object({
    size: z.enum(TEMPLATE_PAGE_SIZES),
    orientation: z.enum(TEMPLATE_ORIENTATIONS),
    margins: z.object({
      top: z.number().min(0).max(60),
      right: z.number().min(0).max(60),
      bottom: z.number().min(0).max(60),
      left: z.number().min(0).max(60),
    }),
  }),
  branding: z.object({
    showLogo: z.boolean(),
    logoUrl: z.string().max(600).nullish(),
    watermarkText: z.string().max(120).nullish(),
    watermarkOpacity: z.number().min(0).max(1),
  }),
  header: z.object({ enabled: z.boolean(), repeatOnEveryPage: z.boolean(), body: z.string().max(2000).optional() }),
  footer: z.object({
    enabled: z.boolean(),
    repeatOnEveryPage: z.boolean(),
    body: z.string().max(2000).optional(),
    showPageNumbers: z.boolean(),
  }),
  styles: z.object({
    fontFamily: z.string().min(1).max(60),
    baseFontSize: z.number().min(6).max(18),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Must be a hex colour such as #b91c1c'),
    tableBorders: z.boolean(),
    zebraRows: z.boolean(),
  }),
  /** At least one section, or there is nothing to print. */
  sections: z.array(templateSectionSchema).min(1).max(40),
});

export const createDocumentTemplateSchema = z.object({
  name: z.string().min(1, 'Template name is required').max(150),
  documentType: z.enum(TEMPLATE_DOCUMENT_TYPES),
  description: z.string().max(500).nullish(),
  /** Optional rather than defaulted, so the inferred input type stays assignable from the client. */
  language: z.string().max(20).optional(),
  /** Omit to start from the built-in preset for this document type. */
  definition: templateDefinitionSchema.optional(),
  /** Copy an existing template's current version instead of the preset. */
  copyFromTemplateId: z.string().uuid().optional(),
});

export const updateDocumentTemplateSchema = z.object({
  name: z.string().min(1).max(150).optional(),
  description: z.string().max(500).nullish(),
  language: z.string().max(20).optional(),
  status: z.enum(TEMPLATE_STATUSES).optional(),
});

/** Saves the working draft of a template's design. Does not publish it. */
export const saveTemplateDraftSchema = z.object({
  definition: templateDefinitionSchema,
  changeNote: z.string().max(300).nullish(),
});

/** Freezes the current draft as a numbered, immutable version (spec §21). */
export const publishTemplateVersionSchema = z.object({
  changeNote: z.string().max(300).nullish(),
});

export const documentTemplateListQuerySchema = z.object({
  documentType: z.enum(TEMPLATE_DOCUMENT_TYPES).optional(),
  status: z.enum(TEMPLATE_STATUSES).optional(),
  search: z.string().max(150).optional(),
  includeArchived: z.coerce.boolean().optional(),
  page: z.coerce.number().min(1).default(1),
  pageSize: z.coerce.number().min(1).max(200).default(50),
});

/** Renders a template against a real document, for preview and for printing (spec §22). */
export const renderTemplateQuerySchema = z.object({
  documentType: z.enum(TEMPLATE_DOCUMENT_TYPES),
  documentId: z.string().uuid(),
  /** Omit to use the document's stamped version, else the template's published one. */
  templateId: z.string().uuid().optional(),
  versionId: z.string().uuid().optional(),
  /**
   * Render the working draft rather than the published version — what the
   * designer's preview needs, so a change can be seen before it goes live.
   */
  useDraft: z.coerce.boolean().optional(),
});

/** Generating a document for real — this one stamps, so it is a write (spec §22). */
export const generateDocumentSchema = z.object({
  documentType: z.enum(TEMPLATE_DOCUMENT_TYPES),
  documentId: z.string().uuid(),
  /** Print with a named template instead of the stamped or default one. */
  templateId: z.string().uuid().optional(),
  /** Deliberately re-stamp a document that has already been generated. */
  regenerate: z.boolean().optional(),
});

export type GenerateDocumentInput = z.infer<typeof generateDocumentSchema>;
export type CreateDocumentTemplateInput = z.infer<typeof createDocumentTemplateSchema>;
export type UpdateDocumentTemplateInput = z.infer<typeof updateDocumentTemplateSchema>;
export type SaveTemplateDraftInput = z.infer<typeof saveTemplateDraftSchema>;
export type PublishTemplateVersionInput = z.infer<typeof publishTemplateVersionSchema>;
export type DocumentTemplateListQuery = z.infer<typeof documentTemplateListQuerySchema>;
export type RenderTemplateQuery = z.infer<typeof renderTemplateQuerySchema>;
