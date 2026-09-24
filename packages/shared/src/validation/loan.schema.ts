import { z } from 'zod';

export const LOAN_KINDS = ['LOAN', 'SALARY_ADVANCE'] as const;
export type LoanKind = (typeof LOAN_KINDS)[number];

export const LOAN_STATUSES = ['PENDING', 'APPROVED', 'DISBURSED', 'CLOSED', 'REJECTED', 'CANCELLED'] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const LOAN_INTEREST_METHODS = ['NONE', 'FLAT', 'REDUCING'] as const;
export type LoanInterestMethod = (typeof LOAN_INTEREST_METHODS)[number];

export const REIMBURSEMENT_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'PAID', 'CANCELLED'] as const;
export type ReimbursementStatus = (typeof REIMBURSEMENT_STATUSES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/* --------------------------------- Loans -------------------------------- */

export const createLoanSchema = z
  .object({
    employeeId: z.string().uuid(),
    kind: z.enum(LOAN_KINDS).default('LOAN'),
    principalAmount: z.number().min(1, 'A loan needs an amount').max(99_999_999),
    interestMethod: z.enum(LOAN_INTEREST_METHODS).default('NONE'),
    interestRate: z.number().min(0).max(100).default(0),
    tenureMonths: z.number().int().min(1, 'At least one instalment').max(600),
    requestDate: isoDate,
    /** The first payroll period an instalment comes out of. */
    firstDeductionYear: z.number().int().min(2000).max(2100),
    firstDeductionMonth: z.number().int().min(1).max(12),
    purpose: z.string().max(1000).nullish(),
  })
  .superRefine((loan, ctx) => {
    if (loan.interestMethod !== 'NONE' && loan.interestRate <= 0) {
      ctx.addIssue({ code: 'custom', path: ['interestRate'], message: 'Choose a rate, or set the method to no interest' });
    }
    if (loan.interestMethod === 'NONE' && loan.interestRate > 0) {
      ctx.addIssue({ code: 'custom', path: ['interestMethod'], message: 'A rate was entered but no interest method is set' });
    }
    // An advance is by definition settled in one go; a multi-month "advance" is
    // a loan, and calling it one keeps the schedule honest.
    if (loan.kind === 'SALARY_ADVANCE' && loan.tenureMonths > 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['tenureMonths'],
        message: 'A salary advance is recovered in one instalment. Raise it as a loan for a longer recovery.',
      });
    }
  });

export const decideLoanSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  decisionRemarks: z.string().max(1000).nullish(),
});

export const disburseLoanSchema = z.object({
  disbursedDate: isoDate,
});

/** A repayment outside payroll — a lump sum, or a write-off. */
export const recordRepaymentSchema = z.object({
  amount: z.number().min(0.01).max(99_999_999),
  repaymentDate: isoDate,
  source: z.enum(['MANUAL', 'WAIVER', 'SETTLEMENT']).default('MANUAL'),
  notes: z.string().max(1000).nullish(),
});

export const loanListQuerySchema = z.object({
  employeeId: z.string().uuid().optional(),
  status: z.enum(LOAN_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

/** Works out the instalment before the loan is committed to. */
export const previewLoanSchema = z.object({
  principalAmount: z.number().min(1).max(99_999_999),
  interestMethod: z.enum(LOAN_INTEREST_METHODS).default('NONE'),
  interestRate: z.number().min(0).max(100).default(0),
  tenureMonths: z.number().int().min(1).max(600),
});

/* ----------------------------- Reimbursements --------------------------- */

export const createReimbursementSchema = z.object({
  employeeId: z.string().uuid(),
  category: z.string().min(1, 'Say what the expense was for').max(100),
  expenseDate: isoDate,
  claimedAmount: z.number().min(0.01, 'A claim needs an amount').max(9_999_999),
  description: z.string().min(1, 'Describe the expense').max(1000),
  documentId: z.string().uuid().nullish(),
  isTaxable: z.boolean().default(false),
});

export const decideReimbursementSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    /** Defaults to the claimed amount; may be cut back, never raised. */
    approvedAmount: z.number().min(0).max(9_999_999).optional(),
    isTaxable: z.boolean().optional(),
    decisionRemarks: z.string().max(1000).nullish(),
  })
  .superRefine((body, ctx) => {
    if (body.decision === 'REJECTED' && body.approvedAmount !== undefined && body.approvedAmount > 0) {
      ctx.addIssue({ code: 'custom', path: ['approvedAmount'], message: 'A rejected claim pays nothing' });
    }
  });

export const reimbursementListQuerySchema = z.object({
  employeeId: z.string().uuid().optional(),
  status: z.enum(REIMBURSEMENT_STATUSES).optional(),
  fromDate: isoDate.optional(),
  toDate: isoDate.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export type CreateLoanInput = z.infer<typeof createLoanSchema>;
export type DecideLoanInput = z.infer<typeof decideLoanSchema>;
export type DisburseLoanInput = z.infer<typeof disburseLoanSchema>;
export type RecordRepaymentInput = z.infer<typeof recordRepaymentSchema>;
export type LoanListQuery = z.infer<typeof loanListQuerySchema>;
export type PreviewLoanInput = z.infer<typeof previewLoanSchema>;
export type CreateReimbursementInput = z.infer<typeof createReimbursementSchema>;
export type DecideReimbursementInput = z.infer<typeof decideReimbursementSchema>;
export type ReimbursementListQuery = z.infer<typeof reimbursementListQuerySchema>;
