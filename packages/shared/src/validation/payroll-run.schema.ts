import { z } from 'zod';

export const STATUTORY_TYPES = ['PF', 'ESI', 'PT', 'TDS', 'LWF'] as const;
export type StatutoryTypeCode = (typeof STATUTORY_TYPES)[number];

export const PAYROLL_RUN_STATUSES = ['DRAFT', 'CALCULATED', 'PENDING_APPROVAL', 'APPROVED', 'PAID', 'CANCELLED'] as const;
export type PayrollRunStatus = (typeof PAYROLL_RUN_STATUSES)[number];

export const PAYSLIP_ITEM_KINDS = ['EARNING', 'DEDUCTION', 'EMPLOYER_CONTRIBUTION'] as const;
export type PayslipItemKind = (typeof PAYSLIP_ITEM_KINDS)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/* ---------------------------- Statutory rates --------------------------- */

export const statutorySlabSchema = z
  .object({
    fromAmount: z.number().min(0),
    /** Null means "and above". */
    toAmount: z.number().min(0).nullable(),
    /** A flat charge for the band — how professional tax works. */
    amount: z.number().min(0).optional(),
    /** A rate on the part of income inside the band — how income tax works. */
    percent: z.number().min(0).max(100).optional(),
  })
  .superRefine((slab, ctx) => {
    if (slab.toAmount !== null && slab.toAmount < slab.fromAmount) {
      ctx.addIssue({ code: 'custom', path: ['toAmount'], message: 'The upper bound cannot be below the lower one' });
    }
    if (slab.amount === undefined && slab.percent === undefined) {
      ctx.addIssue({ code: 'custom', path: ['amount'], message: 'A band needs either a flat amount or a percentage' });
    }
  });

export const createStatutoryRateSchema = z
  .object({
    statutoryType: z.enum(STATUTORY_TYPES),
    stateCode: z.string().max(10).nullish(),
    effectiveFrom: isoDate,

    employeeRate: z.number().min(0).max(100).nullish(),
    employerRate: z.number().min(0).max(100).nullish(),
    wageCeiling: z.number().min(0).nullish(),
    capAtCeiling: z.boolean().default(true),
    eligibilityCeiling: z.number().min(0).nullish(),

    slabs: z.array(statutorySlabSchema).max(30).default([]),
    monthOverrides: z.record(z.string(), z.number().min(0)).default({}),
    standardDeduction: z.number().min(0).nullish(),

    rounding: z.number().min(0).max(100).default(1),
    notes: z.string().max(1000).nullish(),
  })
  .superRefine((rate, ctx) => {
    // Each kind needs different fields, and a rate missing the one it needs
    // would silently compute zero for everybody.
    if ((rate.statutoryType === 'PF' || rate.statutoryType === 'ESI') && rate.employeeRate == null) {
      ctx.addIssue({ code: 'custom', path: ['employeeRate'], message: `${rate.statutoryType} needs an employee rate` });
    }
    if (rate.statutoryType === 'PT' && rate.slabs.length === 0 && Object.keys(rate.monthOverrides).length === 0) {
      ctx.addIssue({ code: 'custom', path: ['slabs'], message: 'Professional tax needs at least one slab' });
    }
    if (rate.statutoryType === 'TDS' && rate.slabs.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['slabs'], message: 'Income tax needs at least one slab' });
    }

    // Overlapping or gapped bands make which one applies depend on row order.
    const bands = [...rate.slabs].sort((a, b) => a.fromAmount - b.fromAmount);
    for (let i = 1; i < bands.length; i += 1) {
      const previous = bands[i - 1]!;
      const current = bands[i]!;
      if (previous.toAmount === null) {
        ctx.addIssue({ code: 'custom', path: ['slabs'], message: 'An open-ended band must be the last one' });
        break;
      }
      if (current.fromAmount <= previous.toAmount) {
        ctx.addIssue({
          code: 'custom',
          path: ['slabs'],
          message: `Bands overlap: ${previous.fromAmount}–${previous.toAmount} and ${current.fromAmount}–${current.toAmount ?? 'above'}`,
        });
        break;
      }
    }
  });

export const updateStatutorySettingsSchema = z.object({
  pfEnabled: z.boolean().optional(),
  esiEnabled: z.boolean().optional(),
  ptEnabled: z.boolean().optional(),
  tdsEnabled: z.boolean().optional(),
  lwfEnabled: z.boolean().optional(),
  defaultStateCode: z.string().max(10).nullish(),
  pfEstablishmentCode: z.string().max(50).nullish(),
  esiEstablishmentCode: z.string().max(50).nullish(),
  tanNumber: z.string().max(20).nullish(),
});

/* -------------------- Statutory form applicability ----------------------- */

const statutoryFormApplicabilityShape = z.object({
  establishmentType: z.string().min(1, 'Establishment type is required').max(150),
  actName: z.string().min(1, 'Act name is required').max(255),
  ruleReference: z.string().max(150).optional(),
  formCode: z.string().min(1, 'Form code is required').max(50),
  formName: z.string().min(1, 'Form name is required').max(200),
  /** An `HrReportSpec.id` for a tabular register (e.g. 'salary-register'), or blank if this form has no matching report. */
  reportId: z.string().max(100).optional(),
  /** A document-template `documentType` for a printable prescribed form (e.g. 'PAYSLIP'), or blank. */
  documentType: z.string().max(50).optional(),
  requiredFieldsNote: z.string().max(2000).optional(),
  effectiveFrom: isoDate,
  effectiveTo: isoDate.nullish(),
  isActive: z.boolean().default(true),
});

/** `.partial()` can't follow `.superRefine()` in Zod v4, so the effective-date check is applied separately to each of create/update rather than baked into one base schema. */
function checkEffectiveRange<T extends { effectiveFrom?: string; effectiveTo?: string | null }>(v: T, ctx: z.RefinementCtx) {
  if (v.effectiveTo && v.effectiveFrom && v.effectiveTo < v.effectiveFrom) {
    ctx.addIssue({ code: 'custom', path: ['effectiveTo'], message: 'The end date cannot be before the effective date' });
  }
}

export const createStatutoryFormApplicabilitySchema = statutoryFormApplicabilityShape.superRefine(checkEffectiveRange);
export type CreateStatutoryFormApplicabilityInput = z.infer<typeof createStatutoryFormApplicabilitySchema>;
export const updateStatutoryFormApplicabilitySchema = statutoryFormApplicabilityShape.partial().superRefine(checkEffectiveRange);
export type UpdateStatutoryFormApplicabilityInput = z.infer<typeof updateStatutoryFormApplicabilitySchema>;

export const statutoryFormApplicabilityQuerySchema = z.object({
  establishmentType: z.string().max(150).optional(),
  /** Only rows in force on this date (effectiveFrom <= date <= effectiveTo-or-open). Defaults to today when omitted by the service, not here, so "today" is evaluated server-side. */
  asOf: isoDate.optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(50),
});
export type StatutoryFormApplicabilityQuery = z.infer<typeof statutoryFormApplicabilityQuerySchema>;

/* ------------------------------ Payroll runs ---------------------------- */

export const createPayrollRunSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
});

export const approvePayrollRunSchema = z.object({
  remarks: z.string().max(1000).nullish(),
});

export type StatutorySlabInput = z.infer<typeof statutorySlabSchema>;
export type CreateStatutoryRateInput = z.infer<typeof createStatutoryRateSchema>;
export type UpdateStatutorySettingsInput = z.infer<typeof updateStatutorySettingsSchema>;
export type CreatePayrollRunInput = z.infer<typeof createPayrollRunSchema>;
export type ApprovePayrollRunInput = z.infer<typeof approvePayrollRunSchema>;
