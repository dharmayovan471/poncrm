import { z } from 'zod';

import { DAY_PORTION_VALUES } from './leave.schema';

/**
 * Employee self-service (spec §45).
 *
 * Every schema here deliberately omits `employeeId`. The whole security
 * property of the `/api/hrms/me` namespace is that there is no id to tamper
 * with: the employee is resolved from the session, so a request cannot ask
 * about somebody else even by accident.
 */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/** A month of the employee's own attendance, leave or payslips. */
export const selfPeriodQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12),
});

export const selfLeaveQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

/** Applying for leave. The same rules as the HR-side request, minus the employee. */
export const applySelfLeaveSchema = z
  .object({
    leaveTypeId: z.string().uuid(),
    fromDate: isoDate,
    toDate: isoDate,
    fromPortion: z.enum(DAY_PORTION_VALUES).default('FULL_DAY'),
    toPortion: z.enum(DAY_PORTION_VALUES).default('FULL_DAY'),
    reason: z.string().min(1, 'Say why the leave is needed').max(1000),
    documentId: z.string().uuid().nullish(),
  })
  .superRefine((body, ctx) => {
    if (body.toDate < body.fromDate) {
      ctx.addIssue({ code: 'custom', path: ['toDate'], message: 'The end date cannot be before the start date' });
    }
  });

/** Raising an expense claim against oneself. */
export const raiseSelfClaimSchema = z.object({
  category: z.string().min(1, 'Name the category').max(100),
  expenseDate: isoDate,
  claimedAmount: z.number().min(0.01).max(9_999_999),
  description: z.string().min(1, 'Say what the expense was').max(2000),
  documentId: z.string().uuid().nullish(),
});

export type SelfPeriodQuery = z.infer<typeof selfPeriodQuerySchema>;
export type SelfLeaveQuery = z.infer<typeof selfLeaveQuerySchema>;
export type ApplySelfLeaveInput = z.infer<typeof applySelfLeaveSchema>;
export type RaiseSelfClaimInput = z.infer<typeof raiseSelfClaimSchema>;
