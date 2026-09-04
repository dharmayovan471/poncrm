import { z } from 'zod';

export const QUESTION_TYPES = ['TEXT', 'TEXTAREA', 'NUMBER', 'DECIMAL', 'YES_NO', 'DROPDOWN', 'MULTISELECT', 'DATE', 'FILE_UPLOAD', 'RADIO', 'DATETIME'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

/**
 * Spec-readable labels for the type picker. `DROPDOWN`/`RADIO` and
 * `MULTISELECT` already cover "Single Select"/"Checkbox" terminology a
 * requirements doc might use — the parenthetical maps that vocabulary onto
 * what's actually offered instead of adding near-duplicate widgets.
 * "Rich Text" is intentionally not a distinct type — `TEXTAREA` covers it
 * without pulling in a WYSIWYG/sanitization dependency for one field.
 */
export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  TEXT: 'Short Text',
  TEXTAREA: 'Long Text (multi-line)',
  NUMBER: 'Number',
  DECIMAL: 'Decimal',
  YES_NO: 'Yes / No',
  DROPDOWN: 'Dropdown (single select)',
  RADIO: 'Radio buttons (single select)',
  MULTISELECT: 'Multi Select (checkboxes)',
  DATE: 'Date',
  DATETIME: 'Date & Time',
  FILE_UPLOAD: 'File Upload',
};

const optionSchema = z.object({ value: z.string().min(1).max(100), label: z.string().min(1).max(150) });

const fileConfigSchema = z.object({
  allowMultiple: z.boolean().default(false),
  maxSizeMb: z.number().positive().max(100).default(10),
  allowedExtensions: z.array(z.string().max(10)).max(20).default(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'jpeg', 'png', 'dwg']),
});

export const createProductQuestionSchema = z
  .object({
    questionCode: z.string().min(1, 'Code is required').max(30),
    question: z.string().min(1, 'Question text is required').max(1000),
    questionType: z.enum(QUESTION_TYPES),
    options: z.array(optionSchema).max(50).optional(),
    fileConfig: fileConfigSchema.optional(),
    placeholder: z.string().max(150).optional(),
    helpText: z.string().max(500).optional(),
    isRequired: z.boolean().default(false),
    displayOrder: z.number().int().min(0).max(9999).default(0),
    isActive: z.boolean().default(true),
    /**
     * Which template this question belongs to. Optional in this schema —
     * requests through the Purchase product-scoped route never carry one,
     * since the service resolves/auto-provisions a default product-level
     * template there; every other entry point supplies it explicitly.
     */
    templateId: z.string().uuid().optional(),
  })
  .refine((v) => !['DROPDOWN', 'MULTISELECT', 'RADIO'].includes(v.questionType) || (v.options && v.options.length > 0), {
    message: 'Dropdown, radio and multi-select questions need at least one option',
    path: ['options'],
  });
export type CreateProductQuestionInput = z.infer<typeof createProductQuestionSchema>;

export const updateProductQuestionSchema = z.object({
  question: z.string().min(1).max(1000).optional(),
  options: z.array(optionSchema).max(50).optional(),
  fileConfig: fileConfigSchema.optional(),
  placeholder: z.string().max(150).optional(),
  helpText: z.string().max(500).optional(),
  isRequired: z.boolean().optional(),
  displayOrder: z.number().int().min(0).max(9999).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateProductQuestionInput = z.infer<typeof updateProductQuestionSchema>;
