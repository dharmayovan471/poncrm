import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { employees } from './employees.schema';
import { payrollRuns, payslips } from './payroll-run.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/**
 * Loans, advances and reimbursements (spec §40–41).
 *
 * Both feed the payroll run: a loan takes an instalment out of pay, a
 * reimbursement puts money in. Both therefore follow the same discipline as
 * everything else payroll consumes — approval before anything happens, and an
 * append-only trail of what was actually deducted or paid, so a balance can be
 * explained rather than merely asserted.
 */

/* ------------------------------------------------------------------ */
/* Loans and advances                                                  */
/* ------------------------------------------------------------------ */

/**
 * An advance is a loan repaid in one instalment; the distinction is how people
 * talk about them, not how they behave, so one table serves both.
 */
export const loanKindEnum = pgEnum('hr_loan_kind', ['LOAN', 'SALARY_ADVANCE']);

export const loanStatusEnum = pgEnum('hr_loan_status', [
  'PENDING',
  'APPROVED',
  'DISBURSED',
  'CLOSED',
  'REJECTED',
  'CANCELLED',
]);

/**
 * How interest is charged.
 *
 * FLAT charges the whole term's interest on the original principal and spreads
 * it evenly; REDUCING charges each month on what is still owed. They give
 * materially different totals, so which one applies is stated rather than
 * assumed — and NONE is a real and common answer for a staff advance.
 */
export const loanInterestEnum = pgEnum('hr_loan_interest_method', ['NONE', 'FLAT', 'REDUCING']);

export const employeeLoans = pgTable(
  'hr_employee_loans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),

    documentNumber: varchar('document_number', { length: 50 }).notNull(),
    kind: loanKindEnum('kind').default('LOAN').notNull(),

    principalAmount: numeric('principal_amount', { precision: 14, scale: 2 }).notNull(),
    interestMethod: loanInterestEnum('interest_method').default('NONE').notNull(),
    /** Annual rate. Zero with method NONE is the ordinary case for an advance. */
    interestRate: numeric('interest_rate', { precision: 6, scale: 3 }).default('0').notNull(),

    tenureMonths: integer('tenure_months').notNull(),
    /** Instalment, computed on approval and then fixed for the life of the loan. */
    emiAmount: numeric('emi_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    /** Total interest the schedule will charge, so the employee sees the cost up front. */
    totalInterest: numeric('total_interest', { precision: 14, scale: 2 }).default('0').notNull(),

    requestDate: date('request_date').notNull(),
    disbursedDate: date('disbursed_date'),
    /** The first payroll period an instalment is taken from. */
    firstDeductionYear: integer('first_deduction_year'),
    firstDeductionMonth: integer('first_deduction_month'),

    /*
     * What is still owed. Moved only by `hr_loan_repayments` rows, never set
     * directly — the same rule the leave balance follows, and for the same
     * reason: a figure nobody can explain is a figure nobody can defend.
     */
    outstandingPrincipal: numeric('outstanding_principal', { precision: 14, scale: 2 }).default('0').notNull(),
    outstandingInterest: numeric('outstanding_interest', { precision: 14, scale: 2 }).default('0').notNull(),
    totalRepaid: numeric('total_repaid', { precision: 14, scale: 2 }).default('0').notNull(),

    purpose: text('purpose'),
    status: loanStatusEnum('status').default('PENDING').notNull(),

    decidedBy: uuid('decided_by').references(() => users.id),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionRemarks: text('decision_remarks'),
    closedAt: timestamp('closed_at', { withTimezone: true }),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('hr_employee_loans_tenant_idx').on(table.tenantId),
    index('hr_employee_loans_status_idx').on(table.tenantId, table.status),
    index('hr_employee_loans_employee_idx').on(table.tenantId, table.employeeId),
    uniqueIndex('hr_employee_loans_number_idx').on(table.tenantId, table.documentNumber),
  ],
);

/** Where a repayment came from. */
export const loanRepaymentSourceEnum = pgEnum('hr_loan_repayment_source', ['PAYROLL', 'MANUAL', 'WAIVER', 'SETTLEMENT']);

/**
 * Every movement of a loan balance, append-only.
 *
 * A payroll run writes one row per loan it deducted from; a lump-sum repayment
 * or a waiver writes one too. Reversing a payroll run deletes its rows, which
 * is why the outstanding balance is recomputed from these rather than nudged.
 */
export const loanRepayments = pgTable(
  'hr_loan_repayments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    loanId: uuid('loan_id')
      .notNull()
      .references(() => employeeLoans.id),

    source: loanRepaymentSourceEnum('source').default('PAYROLL').notNull(),
    /** Set when the repayment came out of a payroll run. */
    payrollRunId: uuid('payroll_run_id').references(() => payrollRuns.id),
    payslipId: uuid('payslip_id').references(() => payslips.id),

    repaymentDate: date('repayment_date').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    principalComponent: numeric('principal_component', { precision: 14, scale: 2 }).default('0').notNull(),
    interestComponent: numeric('interest_component', { precision: 14, scale: 2 }).default('0').notNull(),
    /** The principal still owed after this row, so the trail reads without re-summing. */
    outstandingAfter: numeric('outstanding_after', { precision: 14, scale: 2 }).notNull(),

    notes: text('notes'),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('hr_loan_repayments_tenant_idx').on(table.tenantId),
    index('hr_loan_repayments_loan_idx').on(table.loanId, table.repaymentDate),
    index('hr_loan_repayments_run_idx').on(table.payrollRunId),
    /*
     * One payroll repayment per loan per run. A recalculated run deletes its
     * rows first, so this catches a double-deduction rather than an honest
     * re-run.
     */
    uniqueIndex('hr_loan_repayments_run_loan_idx')
      .on(table.loanId, table.payrollRunId)
      .where(sql`payroll_run_id is not null`),
  ],
);

/* ------------------------------------------------------------------ */
/* Reimbursements                                                      */
/* ------------------------------------------------------------------ */

export const reimbursementStatusEnum = pgEnum('hr_reimbursement_status', [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'PAID',
  'CANCELLED',
]);

export const reimbursementClaims = pgTable(
  'hr_reimbursement_claims',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),

    documentNumber: varchar('document_number', { length: 50 }).notNull(),

    /** Free text rather than a master: what a company reimburses varies too much to enumerate. */
    category: varchar('category', { length: 100 }).notNull(),
    expenseDate: date('expense_date').notNull(),
    claimedAmount: numeric('claimed_amount', { precision: 14, scale: 2 }).notNull(),
    /** What the approver allowed. May be less than claimed, never more. */
    approvedAmount: numeric('approved_amount', { precision: 14, scale: 2 }),

    description: text('description').notNull(),
    /** The receipt, held in employee documents. */
    documentId: uuid('document_id'),

    /**
     * Whether the payment is taxable in the employee's hands.
     *
     * A genuine business expense reimbursed against a receipt usually is not;
     * an allowance paid as a round sum usually is. Which applies is a decision
     * about the claim, so it is recorded on the claim.
     */
    isTaxable: boolean('is_taxable').default(false).notNull(),

    status: reimbursementStatusEnum('status').default('PENDING').notNull(),
    decidedBy: uuid('decided_by').references(() => users.id),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionRemarks: text('decision_remarks'),

    /** The run that actually paid it, set when that run is calculated. */
    paidInRunId: uuid('paid_in_run_id').references(() => payrollRuns.id),
    paidInPayslipId: uuid('paid_in_payslip_id').references(() => payslips.id),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('hr_reimbursement_tenant_idx').on(table.tenantId),
    index('hr_reimbursement_status_idx').on(table.tenantId, table.status),
    index('hr_reimbursement_employee_idx').on(table.tenantId, table.employeeId, table.expenseDate),
    index('hr_reimbursement_run_idx').on(table.paidInRunId),
    uniqueIndex('hr_reimbursement_number_idx').on(table.tenantId, table.documentNumber),
  ],
);
