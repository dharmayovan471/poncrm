import { z } from 'zod';

export const EXIT_STATUSES = ['INITIATED', 'IN_CLEARANCE', 'CLEARED', 'SETTLED', 'CANCELLED'] as const;
export type ExitStatus = (typeof EXIT_STATUSES)[number];

export const CLEARANCE_STATUSES = ['PENDING', 'CLEARED', 'BLOCKED'] as const;
export type ClearanceStatus = (typeof CLEARANCE_STATUSES)[number];

export const FNF_STATUSES = ['DRAFT', 'APPROVED', 'PAID', 'CANCELLED'] as const;
export type FnfStatus = (typeof FNF_STATUSES)[number];

export const FNF_ITEM_SOURCES = [
  'SALARY',
  'LEAVE_ENCASHMENT',
  'REIMBURSEMENT',
  'GRATUITY',
  'BONUS',
  'NOTICE_RECOVERY',
  'LOAN_RECOVERY',
  'CLEARANCE_RECOVERY',
  'STATUTORY',
  'OTHER',
] as const;
export type FnfItemSource = (typeof FNF_ITEM_SOURCES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/* --------------------------------- Exit --------------------------------- */

export const createExitSchema = z
  .object({
    employeeId: z.string().uuid(),
    exitTypeId: z.string().uuid().nullish(),
    exitReasonId: z.string().uuid().nullish(),
    noticeDate: isoDate,
    lastWorkingDate: isoDate,
    /** From policy. Copied onto the exit so a later policy change cannot restate it. */
    noticeDaysRequired: z.number().int().min(0).max(365).default(0),
    noticeShortfallWaived: z.boolean().default(false),
    remarks: z.string().max(1000).nullish(),
    /** The departments that must sign off. Seeded here so the list is deliberate. */
    clearanceDepartments: z.array(z.string().min(1).max(100)).max(20).default([]),
  })
  .superRefine((body, ctx) => {
    if (body.lastWorkingDate < body.noticeDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['lastWorkingDate'],
        message: 'The last working day cannot be before notice was given',
      });
    }
  });

export const updateExitSchema = z.object({
  lastWorkingDate: isoDate.optional(),
  noticeDaysRequired: z.number().int().min(0).max(365).optional(),
  noticeShortfallWaived: z.boolean().optional(),
  exitTypeId: z.string().uuid().nullish(),
  exitReasonId: z.string().uuid().nullish(),
  remarks: z.string().max(1000).nullish(),
});

export const exitListQuerySchema = z.object({
  employeeId: z.string().uuid().optional(),
  status: z.enum(EXIT_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

/* ------------------------------ Clearance ------------------------------- */

export const addClearanceItemSchema = z.object({
  department: z.string().min(1, 'Name the department').max(100),
  description: z.string().max(300).nullish(),
});

export const decideClearanceSchema = z
  .object({
    status: z.enum(['CLEARED', 'BLOCKED']),
    remarks: z.string().max(1000).nullish(),
    /** Money this department says is owed, carried into the settlement. */
    recoveryAmount: z.number().min(0).max(9_999_999).default(0),
  })
  .superRefine((body, ctx) => {
    // A block with no explanation leaves the employee with nothing to act on.
    if (body.status === 'BLOCKED' && !body.remarks?.trim()) {
      ctx.addIssue({ code: 'custom', path: ['remarks'], message: 'Say what is outstanding' });
    }
  });

/* --------------------------- Full and final ----------------------------- */

/**
 * Figures the settlement cannot derive and somebody has to state.
 *
 * Gratuity especially: the eligibility rule and the formula differ by
 * jurisdiction and by how a company treats service, so it is entered rather
 * than computed from an assumption nobody stated.
 */
export const computeFnfSchema = z.object({
  gratuityAmount: z.number().min(0).max(99_999_999).default(0),
  bonusAmount: z.number().min(0).max(99_999_999).default(0),
  /** Days of leave to encash. Defaults to the balance when omitted. */
  leaveEncashmentDays: z.number().min(0).max(365).optional(),
  otherEarnings: z.number().min(0).max(99_999_999).default(0),
  otherEarningsLabel: z.string().max(150).nullish(),
  otherDeductions: z.number().min(0).max(99_999_999).default(0),
  otherDeductionsLabel: z.string().max(150).nullish(),
  remarks: z.string().max(1000).nullish(),
});

export const approveFnfSchema = z.object({
  remarks: z.string().max(1000).nullish(),
});

export type CreateExitInput = z.infer<typeof createExitSchema>;
export type UpdateExitInput = z.infer<typeof updateExitSchema>;
export type ExitListQuery = z.infer<typeof exitListQuerySchema>;
export type AddClearanceItemInput = z.infer<typeof addClearanceItemSchema>;
export type DecideClearanceInput = z.infer<typeof decideClearanceSchema>;
export type ComputeFnfInput = z.infer<typeof computeFnfSchema>;
export type ApproveFnfInput = z.infer<typeof approveFnfSchema>;
