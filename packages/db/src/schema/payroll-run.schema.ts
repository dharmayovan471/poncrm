import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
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
import { salaryStructures } from './payroll.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/**
 * The payroll run (spec §35–38).
 *
 * A run is a snapshot, not a view. Once it is calculated, every figure it needs
 * has been copied onto its own rows: the salary structure, the payable days,
 * the statutory rates, the overtime rate. Re-opening March next year reproduces
 * March exactly, however much has changed since (§74).
 *
 * The status ladder is one-way except for two deliberate reversals. A run may
 * be recalculated while it is DRAFT or CALCULATED, and it may be reopened from
 * APPROVED — both are recorded. From PAID there is no way back: money has left.
 */

export const payrollRunStatusEnum = pgEnum('hr_payroll_run_status', [
  'DRAFT',
  'CALCULATED',
  'PENDING_APPROVAL',
  'APPROVED',
  'PAID',
  'CANCELLED',
]);

/** A problem found by validation, and whether it stops the run. */
export interface PayrollValidationIssue {
  severity: 'ERROR' | 'WARNING';
  code: string;
  message: string;
  employeeId?: string;
  employeeCode?: string;
}

export const payrollRuns = pgTable(
  'hr_payroll_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    /** From the PR series. */
    documentNumber: varchar('document_number', { length: 50 }).notNull(),

    year: integer('year').notNull(),
    month: integer('month').notNull(),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),

    status: payrollRunStatusEnum('status').default('DRAFT').notNull(),

    /*
     * How the month's salary was divided into a day rate, copied from settings
     * at calculation time. Changing the tenant's basis afterwards must not
     * silently restate a run that has already been approved.
     */
    lopBasis: varchar('lop_basis', { length: 20 }),
    /** Days the month was divided by, under that basis. */
    payrollDays: numeric('payroll_days', { precision: 6, scale: 2 }),

    employeeCount: integer('employee_count').default(0).notNull(),
    grossEarnings: numeric('gross_earnings', { precision: 16, scale: 2 }).default('0').notNull(),
    totalDeductions: numeric('total_deductions', { precision: 16, scale: 2 }).default('0').notNull(),
    employerContributions: numeric('employer_contributions', { precision: 16, scale: 2 }).default('0').notNull(),
    netPayable: numeric('net_payable', { precision: 16, scale: 2 }).default('0').notNull(),

    /** What validation found the last time the run was calculated. */
    validationIssues: jsonb('validation_issues').$type<PayrollValidationIssue[]>().default([]).notNull(),

    calculatedBy: uuid('calculated_by').references(() => users.id),
    calculatedAt: timestamp('calculated_at', { withTimezone: true }),
    approvedBy: uuid('approved_by').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    paidBy: uuid('paid_by').references(() => users.id),
    paidAt: timestamp('paid_at', { withTimezone: true }),

    remarks: text('remarks'),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('hr_payroll_runs_tenant_idx').on(table.tenantId),
    index('hr_payroll_runs_status_idx').on(table.tenantId, table.status),
    uniqueIndex('hr_payroll_runs_number_idx').on(table.tenantId, table.documentNumber),
    /*
     * One live run per month. A second run for the same period would pay
     * everybody twice, and no amount of care downstream can undo that.
     */
    uniqueIndex('hr_payroll_runs_period_idx')
      .on(table.tenantId, table.year, table.month)
      .where(sql`status <> 'CANCELLED' and deleted_at is null`),
  ],
);

/**
 * One employee's pay for one run.
 *
 * Everything the payslip needs is here or on its items — the structure it came
 * from is referenced for traceability, but no figure is read back through it.
 */
export const payslips = pgTable(
  'hr_payslips',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    payrollRunId: uuid('payroll_run_id')
      .notNull()
      .references(() => payrollRuns.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),

    /** From the PS series, allocated when the run is approved rather than calculated. */
    documentNumber: varchar('document_number', { length: 50 }),

    /* Employee details as they stood, so a reprint is not affected by a rename. */
    employeeCode: varchar('employee_code', { length: 50 }).notNull(),
    employeeName: varchar('employee_name', { length: 200 }).notNull(),
    /** Several state payslip formats (e.g. Tamil Nadu Form-T) require it printed; blank when the employee record has none. */
    fatherName: varchar('father_name', { length: 200 }),
    designation: varchar('designation', { length: 150 }),
    department: varchar('department', { length: 150 }),
    joiningDate: date('joining_date'),
    /* Bank details, masked on screen but needed for the payment advice. */
    bankName: varchar('bank_name', { length: 150 }),
    bankAccountNumber: varchar('bank_account_number', { length: 60 }),
    bankIfsc: varchar('bank_ifsc', { length: 20 }),
    pan: varchar('pan', { length: 20 }),
    uan: varchar('uan', { length: 30 }),
    esiNumber: varchar('esi_number', { length: 30 }),

    /** The structure the figures came from, for traceability only. */
    salaryStructureId: uuid('salary_structure_id').references(() => salaryStructures.id),

    /* ---- attendance, as the register reported it ---- */
    payrollDays: numeric('payroll_days', { precision: 6, scale: 2 }).notNull(),
    payableDays: numeric('payable_days', { precision: 6, scale: 2 }).notNull(),
    lopDays: numeric('lop_days', { precision: 6, scale: 2 }).default('0').notNull(),
    paidLeaveDays: numeric('paid_leave_days', { precision: 6, scale: 2 }).default('0').notNull(),
    unpaidLeaveDays: numeric('unpaid_leave_days', { precision: 6, scale: 2 }).default('0').notNull(),
    /** Weekly-offs (per the employee's shift pattern) falling inside the period — printed on statutory formats separately from LOP/paid leave. */
    weekOffDays: numeric('week_off_days', { precision: 6, scale: 2 }).default('0').notNull(),
    /** Festival/national holidays (the `holidays` table's `isRecurringYearly` split has no bearing here — this counts any holiday-calendar date inside the period). */
    fhNhDays: numeric('fh_nh_days', { precision: 6, scale: 2 }).default('0').notNull(),
    overtimeMinutes: integer('overtime_minutes').default(0).notNull(),

    /* ---- money ---- */
    grossEarnings: numeric('gross_earnings', { precision: 14, scale: 2 }).default('0').notNull(),
    totalDeductions: numeric('total_deductions', { precision: 14, scale: 2 }).default('0').notNull(),
    employerContributions: numeric('employer_contributions', { precision: 14, scale: 2 }).default('0').notNull(),
    netPay: numeric('net_pay', { precision: 14, scale: 2 }).default('0').notNull(),

    /* Wage bases the statutory amounts were computed on, kept for the returns. */
    pfWages: numeric('pf_wages', { precision: 14, scale: 2 }).default('0').notNull(),
    esiWages: numeric('esi_wages', { precision: 14, scale: 2 }).default('0').notNull(),

    remarks: text('remarks'),

    /**
     * The template version this payslip was generated with (§22).
     *
     * Stamped on first generation so a reprint months later reproduces exactly
     * what the employee received, even after the payslip template has been
     * redesigned. Null until it has been generated once.
     */
    templateVersionId: uuid('template_version_id'),

    /** Set when the payslip has been issued to the employee. */
    isPublished: boolean('is_published').default(false).notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('hr_payslips_tenant_idx').on(table.tenantId),
    index('hr_payslips_run_idx').on(table.payrollRunId),
    index('hr_payslips_employee_idx').on(table.tenantId, table.employeeId),
    uniqueIndex('hr_payslips_run_employee_idx').on(table.payrollRunId, table.employeeId),
  ],
);

/** What a payslip line is. */
export const payslipItemKindEnum = pgEnum('hr_payslip_item_kind', [
  'EARNING',
  'DEDUCTION',
  'EMPLOYER_CONTRIBUTION',
]);

/**
 * The lines of a payslip.
 *
 * Fully snapshotted — component code, name, the rule that produced the amount,
 * and the amount itself. The salary component master can be renamed or retired
 * afterwards and a payslip from last March still prints exactly as it was
 * issued.
 */
export const payslipItems = pgTable(
  'hr_payslip_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    payslipId: uuid('payslip_id')
      .notNull()
      .references(() => payslips.id),

    componentCode: varchar('component_code', { length: 50 }).notNull(),
    componentName: varchar('component_name', { length: 150 }).notNull(),
    kind: payslipItemKindEnum('kind').notNull(),

    /** What the structure said before loss of pay was applied. */
    fullAmount: numeric('full_amount', { precision: 14, scale: 2 }).default('0').notNull(),
    /** What is actually paid, after pro-rating. */
    amount: numeric('amount', { precision: 14, scale: 2 }).default('0').notNull(),

    /** True for PF, ESI, PT and TDS — the lines the statutory engine produced. */
    isStatutory: boolean('is_statutory').default(false).notNull(),
    /**
     * How the figure was arrived at, in words.
     *
     * "12% of PF wages 15,000.00, capped at ceiling" is what turns a payslip
     * query into a two-minute answer instead of an afternoon.
     */
    calculationNote: varchar('calculation_note', { length: 300 }),

    displayOrder: integer('display_order').default(0).notNull(),
  },
  (table) => [
    index('hr_payslip_items_payslip_idx').on(table.payslipId),
    uniqueIndex('hr_payslip_items_unique_idx').on(table.payslipId, table.componentCode, table.kind),
  ],
);
