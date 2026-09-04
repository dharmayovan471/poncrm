import { z } from 'zod';
import { DOCUMENT_TYPES } from '../constants/purchase';

/** Whitelisted so a client can never smuggle an arbitrary key into the pattern the server later interpolates. */
export const NUMBER_PATTERN_COMPONENTS = ['PREFIX', 'CUSTOMER_CODE', 'DIVISION_CODE', 'FINANCIAL_YEAR', 'RUNNING_NUMBER'] as const;
export type NumberPatternComponent = (typeof NUMBER_PATTERN_COMPONENTS)[number];

export const NUMBER_SEPARATORS = ['/', '-', '_', '.', ' '] as const;
export const NUMBER_RESET_TYPES = ['YEARLY', 'CONTINUOUS'] as const;
export type NumberResetType = (typeof NUMBER_RESET_TYPES)[number];

export const documentTypeSchema = z.enum(DOCUMENT_TYPES);

export const upsertDocumentNumberConfigSchema = z
  .object({
    prefix: z.string().min(1, 'Prefix is required').max(20),
    includeCustomerCode: z.boolean().default(false),
    includeDivisionCode: z.boolean().default(false),
    includeFinancialYear: z.boolean().default(false),
    separator: z.enum(NUMBER_SEPARATORS).default('/'),
    startingNumber: z.number().int().positive('Starting number must be greater than 0').default(1),
    numberPadding: z.number().int().min(1).max(10).default(5),
    resetType: z.enum(NUMBER_RESET_TYPES).default('CONTINUOUS'),
    patternComponents: z
      .array(z.enum(NUMBER_PATTERN_COMPONENTS))
      .min(1, 'At least one component is required')
      .refine((c) => c.includes('RUNNING_NUMBER'), 'The pattern must include a running number'),
    isActive: z.boolean().default(true),
  })
  .refine((v) => !v.patternComponents.includes('CUSTOMER_CODE') || v.includeCustomerCode, {
    message: 'Enable "Include Customer Code" to use it in the pattern',
    path: ['patternComponents'],
  })
  .refine((v) => !v.patternComponents.includes('DIVISION_CODE') || v.includeDivisionCode, {
    message: 'Enable "Include Division Code" to use it in the pattern',
    path: ['patternComponents'],
  })
  .refine((v) => !v.patternComponents.includes('FINANCIAL_YEAR') || v.includeFinancialYear, {
    message: 'Enable "Include Financial Year" to use it in the pattern',
    path: ['patternComponents'],
  });
export type UpsertDocumentNumberConfigInput = z.infer<typeof upsertDocumentNumberConfigSchema>;

/** Same shape as an upsert — the preview endpoint previews a hypothetical complete configuration, not a partial one. */
export const previewDocumentNumberSchema = upsertDocumentNumberConfigSchema;
export type PreviewDocumentNumberInput = z.infer<typeof previewDocumentNumberSchema>;
