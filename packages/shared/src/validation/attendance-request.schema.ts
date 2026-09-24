import { z } from 'zod';

export const HR_REQUEST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type HrRequestStatus = (typeof HR_REQUEST_STATUSES)[number];

export const ON_DUTY_PURPOSES = ['CLIENT_VISIT', 'SITE_WORK', 'TRAINING', 'OFFICIAL_TRAVEL', 'OTHER'] as const;
export type OnDutyPurpose = (typeof ON_DUTY_PURPOSES)[number];

export const DAY_PORTIONS = ['FULL_DAY', 'FIRST_HALF', 'SECOND_HALF'] as const;
export type DayPortion = (typeof DAY_PORTIONS)[number];

export const OVERTIME_BASES = ['MULTIPLIER_OF_HOURLY', 'FLAT_PER_HOUR'] as const;
export type OvertimeBasis = (typeof OVERTIME_BASES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM in 24-hour time');

/* ---------------------------- Overtime types ---------------------------- */

export const overtimeTypeSchema = z
  .object({
    code: z.string().min(1, 'Code is required').max(30),
    name: z.string().min(1, 'Name is required').max(150),
    description: z.string().max(500).nullish(),
    calculationBasis: z.enum(OVERTIME_BASES).default('MULTIPLIER_OF_HOURLY'),
    multiplier: z.number().min(0).max(10).default(1),
    flatRatePerHour: z.number().min(0).max(999_999).nullish(),
    /** 0 means no cap. */
    maxMinutesPerDay: z.number().int().min(0).max(1440).default(0),
    isDefault: z.boolean().default(false),
    isActive: z.boolean().default(true),
    sortOrder: z.number().int().min(0).max(999).default(0),
  })
  .superRefine((type, ctx) => {
    if (type.calculationBasis === 'FLAT_PER_HOUR' && (type.flatRatePerHour === null || type.flatRatePerHour === undefined)) {
      ctx.addIssue({ code: 'custom', path: ['flatRatePerHour'], message: 'A flat rate needs an amount per hour' });
    }
    if (type.calculationBasis === 'MULTIPLIER_OF_HOURLY' && type.multiplier <= 0) {
      ctx.addIssue({ code: 'custom', path: ['multiplier'], message: 'A multiplier must be greater than zero' });
    }
  });

/* -------------------------------- On duty ------------------------------- */

export const createOnDutySchema = z
  .object({
    employeeId: z.string().uuid(),
    fromDate: isoDate,
    toDate: isoDate,
    dayPortion: z.enum(DAY_PORTIONS).default('FULL_DAY'),
    purpose: z.enum(ON_DUTY_PURPOSES).default('CLIENT_VISIT'),
    location: z.string().max(200).nullish(),
    reason: z.string().min(1, 'Say what the work was').max(1000),
  })
  .superRefine((body, ctx) => {
    if (body.toDate < body.fromDate) {
      ctx.addIssue({ code: 'custom', path: ['toDate'], message: 'The end date cannot be before the start date' });
    }
    const days = (Date.parse(body.toDate) - Date.parse(body.fromDate)) / 86_400_000;
    if (days > 60) {
      ctx.addIssue({ code: 'custom', path: ['toDate'], message: 'An on-duty request covers at most about two months' });
    }
    // A half day only means something on a single date; across a range it would
    // be ambiguous which day it applied to.
    if (body.dayPortion !== 'FULL_DAY' && body.fromDate !== body.toDate) {
      ctx.addIssue({ code: 'custom', path: ['dayPortion'], message: 'A half day applies to a single date only' });
    }
  });

/* ------------------------------ Permission ------------------------------ */

export const createPermissionSchema = z
  .object({
    employeeId: z.string().uuid(),
    permissionDate: isoDate,
    fromTime: clockTime,
    toTime: clockTime,
    reason: z.string().min(1, 'Say why the time off is needed').max(1000),
  })
  .superRefine((body, ctx) => {
    // Permission is time off *within* a shift, so it never crosses midnight —
    // an overnight absence is leave, not permission.
    if (body.toTime <= body.fromTime) {
      ctx.addIssue({ code: 'custom', path: ['toTime'], message: 'The end time must be after the start time' });
    }
  });

/* ------------------------------- Overtime ------------------------------- */

export const createOvertimeClaimSchema = z.object({
  employeeId: z.string().uuid(),
  overtimeDate: isoDate,
  overtimeTypeId: z.string().uuid(),
  claimedMinutes: z.number().int().min(1, 'Claim at least a minute').max(1440),
  reason: z.string().max(1000).nullish(),
});

/* ------------------------------- Decisions ------------------------------ */

export const decideRequestSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  decisionRemarks: z.string().max(1000).nullish(),
});

/**
 * An overtime decision may cut the hours back.
 *
 * Separate from the plain decision schema because "approve, but only for two of
 * the three hours claimed" is a real and common outcome, and folding it into a
 * free-text remark would leave payroll with nothing to read.
 */
export const decideOvertimeSchema = decideRequestSchema.extend({
  approvedMinutes: z.number().int().min(0).max(1440).optional(),
});

export const hrRequestListQuerySchema = z.object({
  employeeId: z.string().uuid().optional(),
  status: z.enum(HR_REQUEST_STATUSES).optional(),
  fromDate: isoDate.optional(),
  toDate: isoDate.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export type OvertimeTypeInput = z.infer<typeof overtimeTypeSchema>;
export type CreateOnDutyInput = z.infer<typeof createOnDutySchema>;
export type CreatePermissionInput = z.infer<typeof createPermissionSchema>;
export type CreateOvertimeClaimInput = z.infer<typeof createOvertimeClaimSchema>;
export type DecideRequestInput = z.infer<typeof decideRequestSchema>;
export type DecideOvertimeInput = z.infer<typeof decideOvertimeSchema>;
export type HrRequestListQuery = z.infer<typeof hrRequestListQuerySchema>;
