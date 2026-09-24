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
import { sql } from 'drizzle-orm';
import { employees } from './employees.schema';
import { salaryComponents } from './hrms.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/* ------------------------------------------------------------------ */
/* Tenant payroll settings                                              */
/* ------------------------------------------------------------------ */

/**
 * How a month's salary is divided into a day rate.
 *
 * There is no safe default here — companies genuinely differ, and the choice
 * changes every LOP, arrear and full-and-final figure. So it is configuration,
 * not a constant, and the same reasoning the spec applies to statutory rates
 * (§31: "do not hardcode") applies to this.
 *
 *   CALENDAR_DAYS  divide by the actual days in that month (28-31)
 *   FIXED_30       always divide by 30, so every month pays the same day rate
 *   WORKING_DAYS   divide by the month's working days, excluding weekly offs
 *                  and holidays
 */
export const lopBasisEnum = pgEnum('lop_basis', ['CALENDAR_DAYS', 'FIXED_30', 'WORKING_DAYS']);

export const payrollSettings = pgTable(
  'hr_payroll_settings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    /** Left at CALENDAR_DAYS until a tenant states otherwise; the UI makes the choice explicit. */
    lopBasis: lopBasisEnum('lop_basis').default('CALENDAR_DAYS').notNull(),
    /** Day of the month payroll is normally run on. Informational — it does not gate anything. */
    payrollDay: integer('payroll_day').default(1).notNull(),
    /** Rounding applied to the final net pay. 1 = whole rupees, 0.01 = paise. */
    netRounding: numeric('net_rounding', { precision: 6, scale: 2 }).default('1').notNull(),

    /*
     * Short-permission limits (§28). Companies differ on how much time off
     * within a shift is allowed and how often, so these are configuration
     * rather than constants. 0 means "no limit" on each.
     */
    permissionMaxMinutesPerRequest: integer('permission_max_minutes_per_request').default(120).notNull(),
    permissionMaxPerMonth: integer('permission_max_per_month').default(2).notNull(),
    permissionMaxMinutesPerMonth: integer('permission_max_minutes_per_month').default(240).notNull(),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('hr_payroll_settings_tenant_idx').on(table.tenantId)],
);

/* ------------------------------------------------------------------ */
/* Salary structures (spec §21)                                         */
/* ------------------------------------------------------------------ */

/**
 * A structure is DRAFT while being built, ACTIVE once it takes effect, and
 * SUPERSEDED when a later structure starts. Nothing is ever edited back to
 * DRAFT: a change to someone's pay creates a new row (§21 — "never overwrite
 * historical salary structures"), exactly as quotation revisions do.
 */
export const salaryStructureStatusEnum = pgEnum('salary_structure_status', [
  'DRAFT',
  'PENDING_APPROVAL',
  'ACTIVE',
  'SUPERSEDED',
  'CANCELLED',
]);

/** Why this structure replaced the one before it (§22). */
export const salaryRevisionReasonEnum = pgEnum('salary_revision_reason', [
  'INITIAL',
  'INCREMENT',
  'PROMOTION',
  'REVISION',
  'DESIGNATION_CHANGE',
  'GRADE_CHANGE',
  'TRANSFER',
  'CORRECTION',
]);

export const salaryStructures = pgTable(
  'hr_salary_structures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),

    /** Document number from the shared series (SREV/25-26/0001) once revised. */
    revisionNumber: varchar('revision_number', { length: 50 }),

    effectiveFrom: date('effective_from').notNull(),
    /**
     * Closed when a later structure supersedes this one. Null means "current".
     * Kept rather than derived so a payroll run can find the structure in force
     * on a date with one indexed comparison.
     */
    effectiveTo: date('effective_to'),

    status: salaryStructureStatusEnum('status').default('DRAFT').notNull(),
    revisionReason: salaryRevisionReasonEnum('revision_reason').default('INITIAL').notNull(),
    remarks: text('remarks'),

    /*
     * Totals are stored, not computed on read.
     *
     * They are derived from the items at save time, but a structure that has
     * paid a payslip must keep reporting the figures it paid even if a
     * component master is later renamed or its percentage basis changed.
     */
    grossEarnings: numeric('gross_earnings', { precision: 14, scale: 2 }).default('0').notNull(),
    totalDeductions: numeric('total_deductions', { precision: 14, scale: 2 }).default('0').notNull(),
    employerContributions: numeric('employer_contributions', { precision: 14, scale: 2 }).default('0').notNull(),
    netSalary: numeric('net_salary', { precision: 14, scale: 2 }).default('0').notNull(),
    /** Gross plus employer contributions — what the employee costs the company. */
    ctc: numeric('ctc', { precision: 14, scale: 2 }).default('0').notNull(),

    /** The structure this one replaced, so a revision reads as a chain rather than a set. */
    previousStructureId: uuid('previous_structure_id'),

    approvedBy: uuid('approved_by').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('hr_salary_structures_tenant_idx').on(table.tenantId),
    index('hr_salary_structures_employee_idx').on(table.tenantId, table.employeeId, table.effectiveFrom),
    /**
     * One current structure per employee. Enforced here rather than in the
     * service because two concurrent revisions would otherwise both close the
     * old row and both leave themselves open, and payroll would then pick one
     * of two "current" salaries at random.
     */
    uniqueIndex('hr_salary_structures_current_idx')
      .on(table.tenantId, table.employeeId)
      .where(sql`effective_to is null and status = 'ACTIVE' and deleted_at is null`),
  ],
);

/**
 * How a line's amount is arrived at.
 *
 * PERCENT_OF exists because HRA is "50% of basic", not a number someone
 * retypes on every revision — and when basic changes, the dependent lines must
 * move with it.
 */
export const salaryCalculationTypeEnum = pgEnum('salary_calculation_type', [
  'FIXED',
  'PERCENT_OF_BASIC',
  'PERCENT_OF_GROSS',
  'PERCENT_OF_CTC',
  /** Computed by the statutory engine (PF, ESI, PT, TDS) rather than typed in. */
  'STATUTORY',
  /** Value comes from attendance/overtime at payroll time, not from the structure. */
  'VARIABLE',
]);

export const salaryStructureItems = pgTable(
  'hr_salary_structure_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    structureId: uuid('structure_id')
      .notNull()
      .references(() => salaryStructures.id),
    componentId: uuid('component_id')
      .notNull()
      .references(() => salaryComponents.id),

    /**
     * The component's name and type as they were when this structure was
     * approved. Copied, not joined: renaming "Special Allowance" in the master
     * must not silently relabel a payslip already issued (§26, §74).
     */
    componentCode: varchar('component_code', { length: 30 }).notNull(),
    componentName: varchar('component_name', { length: 150 }).notNull(),
    /** EARNING or DEDUCTION, snapshotted for the same reason. */
    componentType: varchar('component_type', { length: 20 }).notNull(),

    calculationType: salaryCalculationTypeEnum('calculation_type').default('FIXED').notNull(),
    /** Set for PERCENT_OF_* lines; null for FIXED. */
    percentage: numeric('percentage', { precision: 6, scale: 3 }),
    /** The resolved monthly amount. Always populated, including for percentage lines. */
    amount: numeric('amount', { precision: 14, scale: 2 }).default('0').notNull(),

    /** True when the company pays it on top of gross (employer PF share, for example). */
    isEmployerContribution: boolean('is_employer_contribution').default(false).notNull(),
    /** Whether this line counts toward the wage base PF/ESI are computed on. */
    partOfPfWages: boolean('part_of_pf_wages').default(false).notNull(),
    partOfEsiWages: boolean('part_of_esi_wages').default(false).notNull(),
    /** Whether LOP reduces this line. A fixed reimbursement usually should not be pro-rated. */
    proRataOnLop: boolean('pro_rata_on_lop').default(true).notNull(),

    displayOrder: integer('display_order').default(0).notNull(),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('hr_salary_structure_items_tenant_idx').on(table.tenantId),
    index('hr_salary_structure_items_structure_idx').on(table.structureId, table.displayOrder),
    uniqueIndex('hr_salary_structure_items_unique_idx').on(table.structureId, table.componentId),
  ],
);

/**
 * The audit trail of a pay change (§22).
 *
 * Both structures are referenced rather than copied — they are themselves
 * immutable, so pointing at them is enough, and it keeps the before/after
 * comparison honest.
 */
export const salaryRevisions = pgTable(
  'hr_salary_revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),

    revisionNumber: varchar('revision_number', { length: 50 }).notNull(),
    previousStructureId: uuid('previous_structure_id').references(() => salaryStructures.id),
    newStructureId: uuid('new_structure_id')
      .notNull()
      .references(() => salaryStructures.id),

    effectiveFrom: date('effective_from').notNull(),
    reason: salaryRevisionReasonEnum('reason').notNull(),
    remarks: text('remarks'),

    /** Change in CTC, stored so a revision list does not have to join both structures to show the delta. */
    previousCtc: numeric('previous_ctc', { precision: 14, scale: 2 }),
    newCtc: numeric('new_ctc', { precision: 14, scale: 2 }).notNull(),

    /** Designation/grade movement that accompanied the pay change, when there was one. */
    movement: jsonb('movement').$type<{ field: string; from: string | null; to: string | null }[]>().default([]).notNull(),

    approvedBy: uuid('approved_by').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('hr_salary_revisions_tenant_idx').on(table.tenantId),
    index('hr_salary_revisions_employee_idx').on(table.tenantId, table.employeeId, table.effectiveFrom),
    uniqueIndex('hr_salary_revisions_number_idx').on(table.tenantId, table.revisionNumber),
  ],
);
