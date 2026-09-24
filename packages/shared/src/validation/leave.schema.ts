import { z } from 'zod';

export const LEAVE_ACCRUAL_METHODS = ['ANNUAL_LUMP_SUM', 'MONTHLY_ACCRUAL', 'NONE'] as const;
export type LeaveAccrualMethod = (typeof LEAVE_ACCRUAL_METHODS)[number];

export const LEAVE_GENDERS = ['ANY', 'MALE', 'FEMALE'] as const;
export type LeaveApplicableGender = (typeof LEAVE_GENDERS)[number];

export const LEAVE_LEDGER_REASONS = [
  'OPENING',
  'CARRY_FORWARD',
  'ACCRUAL',
  'LEAVE_APPROVED',
  'LEAVE_CANCELLED',
  'ENCASHMENT',
  'ADJUSTMENT',
  'LAPSED',
] as const;
export type LeaveLedgerReason = (typeof LEAVE_LEDGER_REASONS)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/* ------------------------------ Leave types ----------------------------- */

export const leaveTypeSchema = z
  .object({
    code: z.string().min(1, 'Code is required').max(30),
    name: z.string().min(1, 'Name is required').max(150),
    description: z.string().max(500).nullish(),

    isPaid: z.boolean().default(false),
    accrualMethod: z.enum(LEAVE_ACCRUAL_METHODS).default('NONE'),
    annualQuota: z.number().min(0).max(365).default(0),
    accrualPerMonth: z.number().min(0).max(31).default(0),

    carryForwardAllowed: z.boolean().default(false),
    maxCarryForwardDays: z.number().min(0).max(365).default(0),
    encashmentAllowed: z.boolean().default(false),

    allowHalfDay: z.boolean().default(true),
    maxConsecutiveDays: z.number().int().min(0).max(365).default(0),
    minNoticeDays: z.number().int().min(0).max(365).default(0),
    requiresDocument: z.boolean().default(false),

    allowNegativeBalance: z.boolean().default(false),
    applicableAfterMonths: z.number().int().min(0).max(120).default(0),
    applicableGender: z.enum(LEAVE_GENDERS).default('ANY'),
    sandwichWeeklyOff: z.boolean().default(false),

    isActive: z.boolean().default(true),
    sortOrder: z.number().int().min(0).max(999).default(0),
  })
  .superRefine((type, ctx) => {
    if (type.accrualMethod === 'ANNUAL_LUMP_SUM' && type.annualQuota <= 0) {
      ctx.addIssue({ code: 'custom', path: ['annualQuota'], message: 'An annual credit needs a quota above zero' });
    }
    if (type.accrualMethod === 'MONTHLY_ACCRUAL' && type.accrualPerMonth <= 0) {
      ctx.addIssue({ code: 'custom', path: ['accrualPerMonth'], message: 'A monthly accrual needs days per month above zero' });
    }
    // Carry-forward without a cap is legitimate (the cap is 0 = uncapped), but a
    // cap without carry-forward enabled is a contradiction worth catching.
    if (!type.carryForwardAllowed && type.maxCarryForwardDays > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['maxCarryForwardDays'],
        message: 'Turn carry-forward on, or leave the cap at zero',
      });
    }
  });

/* ---------------------------- Leave requests ---------------------------- */

export const DAY_PORTION_VALUES = ['FULL_DAY', 'FIRST_HALF', 'SECOND_HALF'] as const;

export const createLeaveRequestSchema = z
  .object({
    employeeId: z.string().uuid(),
    leaveTypeId: z.string().uuid(),
    fromDate: isoDate,
    toDate: isoDate,
    /** Portion of the first and last day; days between are always full. */
    fromPortion: z.enum(DAY_PORTION_VALUES).default('FULL_DAY'),
    toPortion: z.enum(DAY_PORTION_VALUES).default('FULL_DAY'),
    reason: z.string().min(1, 'Say why the leave is needed').max(1000),
    documentId: z.string().uuid().nullish(),
  })
  .superRefine((body, ctx) => {
    if (body.toDate < body.fromDate) {
      ctx.addIssue({ code: 'custom', path: ['toDate'], message: 'The end date cannot be before the start date' });
    }
    const days = (Date.parse(body.toDate) - Date.parse(body.fromDate)) / 86_400_000;
    if (days > 365) {
      ctx.addIssue({ code: 'custom', path: ['toDate'], message: 'A leave request covers at most a year' });
    }
    // A single-day request has one portion, not two that could disagree.
    if (body.fromDate === body.toDate && body.fromPortion !== body.toPortion) {
      ctx.addIssue({
        code: 'custom',
        path: ['toPortion'],
        message: 'A single-day request has one portion',
      });
    }
  });

/** Preview the cost of a request before committing to it. */
export const previewLeaveSchema = createLeaveRequestSchema;

export const decideLeaveSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  decisionRemarks: z.string().max(1000).nullish(),
});

export const leaveListQuerySchema = z.object({
  employeeId: z.string().uuid().optional(),
  leaveTypeId: z.string().uuid().optional(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']).optional(),
  fromDate: isoDate.optional(),
  toDate: isoDate.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

/* ------------------------------- Balances ------------------------------- */

export const leaveBalanceQuerySchema = z.object({
  employeeId: z.string().uuid().optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

/**
 * A manual correction to a balance.
 *
 * `days` may be negative. A reason is required rather than optional, because a
 * balance that moved without an explanation is the thing an audit stops on.
 */
export const adjustLeaveBalanceSchema = z.object({
  employeeId: z.string().uuid(),
  leaveTypeId: z.string().uuid(),
  year: z.number().int().min(2000).max(2100),
  days: z.number().min(-365).max(365).refine((d) => d !== 0, 'An adjustment of zero days does nothing'),
  notes: z.string().min(1, 'Say why the balance is being adjusted').max(1000),
});

/** Credits one month's accrual to everyone the policy covers. */
export const runAccrualSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
});

export const runCarryForwardSchema = z.object({
  /** The year being closed out — carried days land in `fromYear + 1`'s opening balance. */
  fromYear: z.number().int().min(2000).max(2100),
});

/* ------------------------------ Leave policy ----------------------------- */

export const leavePolicySchema = z.object({
  name: z.string().min(1, 'Name is required').max(150),
  description: z.string().max(500).nullish(),
  /** Null means "every employee category" — see the schema doc comment for the tenant-wide-default fallback this enables. */
  employeeCategoryId: z.string().uuid().nullish(),
  gradeId: z.string().uuid().nullish(),
  isActive: z.boolean().default(true),
  /** The leave types this policy grants. Replaces the whole membership list on every save — simpler than diffing, and a policy's list is short. */
  leaveTypeIds: z.array(z.string().uuid()).min(1, 'A policy needs at least one leave type'),
});

export type LeaveTypeInput = z.infer<typeof leaveTypeSchema>;
export type CreateLeaveRequestInput = z.infer<typeof createLeaveRequestSchema>;
export type PreviewLeaveInput = z.infer<typeof previewLeaveSchema>;
export type DecideLeaveInput = z.infer<typeof decideLeaveSchema>;
export type LeaveListQuery = z.infer<typeof leaveListQuerySchema>;
export type LeaveBalanceQuery = z.infer<typeof leaveBalanceQuerySchema>;
export type AdjustLeaveBalanceInput = z.infer<typeof adjustLeaveBalanceSchema>;
export type RunAccrualInput = z.infer<typeof runAccrualSchema>;
export type RunCarryForwardInput = z.infer<typeof runCarryForwardSchema>;
export type LeavePolicyInput = z.infer<typeof leavePolicySchema>;
