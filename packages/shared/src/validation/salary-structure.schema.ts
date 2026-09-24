import { z } from 'zod';

export const SALARY_CALCULATION_TYPES = [
  'FIXED',
  'PERCENT_OF_BASIC',
  'PERCENT_OF_GROSS',
  'PERCENT_OF_CTC',
  'STATUTORY',
  'VARIABLE',
] as const;
export type SalaryCalculationType = (typeof SALARY_CALCULATION_TYPES)[number];

export const SALARY_REVISION_REASONS = [
  'INITIAL',
  'INCREMENT',
  'PROMOTION',
  'REVISION',
  'DESIGNATION_CHANGE',
  'GRADE_CHANGE',
  'TRANSFER',
  'CORRECTION',
] as const;
export type SalaryRevisionReason = (typeof SALARY_REVISION_REASONS)[number];

export const LOP_BASES = ['CALENDAR_DAYS', 'FIXED_30', 'WORKING_DAYS'] as const;
export type LopBasis = (typeof LOP_BASES)[number];

export const salaryStructureItemSchema = z
  .object({
    componentId: z.string().uuid(),
    calculationType: z.enum(SALARY_CALCULATION_TYPES),
    percentage: z.number().min(0).max(1000).nullish(),
    amount: z.number().min(0).max(99_999_999).nullish(),
    displayOrder: z.number().int().min(0).max(999).optional(),
  })
  .superRefine((item, ctx) => {
    // Caught here rather than server-side so the form can point at the field.
    const needsPercent = item.calculationType.startsWith('PERCENT_OF_');
    if (needsPercent && (item.percentage === null || item.percentage === undefined)) {
      ctx.addIssue({ code: 'custom', path: ['percentage'], message: 'A percentage is required for this calculation type' });
    }
    if (item.calculationType === 'FIXED' && (item.amount === null || item.amount === undefined)) {
      ctx.addIssue({ code: 'custom', path: ['amount'], message: 'An amount is required for a fixed component' });
    }
  });

export const createSalaryStructureSchema = z.object({
  employeeId: z.string().uuid(),
  /** The date the new pay takes effect. The previous structure closes the day before. */
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  revisionReason: z.enum(SALARY_REVISION_REASONS).optional(),
  remarks: z.string().max(1000).nullish(),
  items: z.array(salaryStructureItemSchema).min(1, 'Add at least one component').max(60),
});

/** Preview without saving, so the form can show gross/net as the user types. */
export const previewSalaryStructureSchema = z.object({
  items: z.array(salaryStructureItemSchema).min(1).max(60),
});

export const updatePayrollSettingsSchema = z.object({
  lopBasis: z.enum(LOP_BASES).optional(),
  payrollDay: z.number().int().min(1).max(28).optional(),
  netRounding: z.number().min(0).max(100).optional(),
});

export type CreateSalaryStructureInput = z.infer<typeof createSalaryStructureSchema>;
export type PreviewSalaryStructureInput = z.infer<typeof previewSalaryStructureSchema>;
export type UpdatePayrollSettingsInput = z.infer<typeof updatePayrollSettingsSchema>;
