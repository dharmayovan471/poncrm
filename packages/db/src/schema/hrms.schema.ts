import { sql } from 'drizzle-orm';
import { boolean, date, index, integer, jsonb, numeric, pgEnum, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { masterColumns, masterIndexes } from './crm-masters.schema';
import { tenants } from './tenants.schema';

/* ------------------------------------------------------------------ */
/* Simple lookup masters — code / name / description / active          */
/* ------------------------------------------------------------------ */

export const employeeTypes = pgTable('employee_types', masterColumns(), (t) => masterIndexes(t, 'employee_types'));
export const employeeCategories = pgTable('employee_categories', masterColumns(), (t) => masterIndexes(t, 'employee_categories'));
export const designations = pgTable('designations', masterColumns(), (t) => masterIndexes(t, 'designations'));
export const grades = pgTable('grades', masterColumns(), (t) => masterIndexes(t, 'grades'));
export const joiningTypes = pgTable('joining_types', masterColumns(), (t) => masterIndexes(t, 'joining_types'));
export const shiftTypes = pgTable('shift_types', masterColumns(), (t) => masterIndexes(t, 'shift_types'));
/* Leave types carry a policy; see the table definition further down. */
export const leaveReasons = pgTable('leave_reasons', masterColumns(), (t) => masterIndexes(t, 'leave_reasons'));
export const attendanceStatuses = pgTable('attendance_statuses', masterColumns(), (t) => masterIndexes(t, 'attendance_statuses'));
export const attendanceTypes = pgTable('attendance_types', masterColumns(), (t) => masterIndexes(t, 'attendance_types'));
/* Overtime types carry a rate; see the table definition further down. */
export const payrollFrequencies = pgTable('payroll_frequencies', masterColumns(), (t) => masterIndexes(t, 'payroll_frequencies'));
export const bankAccountTypes = pgTable('bank_account_types', masterColumns(), (t) => masterIndexes(t, 'bank_account_types'));
export const holidayTypes = pgTable('holiday_types', masterColumns(), (t) => masterIndexes(t, 'holiday_types'));
export const documentTypes = pgTable('document_types', masterColumns(), (t) => masterIndexes(t, 'document_types'));
export const employmentTypes = pgTable('employment_types', masterColumns(), (t) => masterIndexes(t, 'employment_types'));
export const exitReasons = pgTable('exit_reasons', masterColumns(), (t) => masterIndexes(t, 'exit_reasons'));
export const exitTypes = pgTable('exit_types', masterColumns(), (t) => masterIndexes(t, 'exit_types'));

/**
 * Employment status. `behaviour` is what the application reads (e.g. is this
 * employee currently payroll-eligible); `name` is what the user sees and can
 * rename/add to freely — mirrors `leadStatuses.behaviour` in
 * crm-masters.schema.ts exactly. "Confirmed" and "Active" both carry
 * behaviour ACTIVE (confirmation is a milestone, not a different payroll
 * state); Resigned/Terminated/Retired all carry EXITED.
 */
export const employmentBehaviourEnum = pgEnum('employment_behaviour', ['PROBATION', 'ACTIVE', 'NOTICE', 'EXITED', 'INACTIVE']);

export const employmentStatuses = pgTable(
  'employment_statuses',
  {
    ...masterColumns(),
    behaviour: employmentBehaviourEnum('behaviour').default('ACTIVE').notNull(),
    isDefault: boolean('is_default').default(false).notNull(),
  },
  (table) => [
    ...masterIndexes(table, 'employment_statuses'),
    index('employment_statuses_tenant_behaviour_idx').on(table.tenantId, table.behaviour),
    uniqueIndex('employment_statuses_tenant_default_idx')
      .on(table.tenantId)
      .where(sql`is_default = true and deleted_at is null`),
  ],
);

/* ------------------------------------------------------------------ */
/* Shifts (spec §25)                                                    */
/* ------------------------------------------------------------------ */

/**
 * A shift, extending the plain code/name master it started as.
 *
 * The timings live on the master rather than in a second `hr_shifts` table so
 * there is one shift list, not two that can disagree. Attendance rows snapshot
 * the timings they were judged against, so editing a shift here never rewrites
 * what was already marked.
 *
 * A shift whose `endTime` is at or before its `startTime` crosses midnight —
 * that is derived where it is needed rather than stored, so the two can never
 * drift out of agreement.
 */
export const shifts = pgTable(
  'shifts',
  {
    ...masterColumns(),

    startTime: varchar('start_time', { length: 5 }).default('09:00').notNull(),
    endTime: varchar('end_time', { length: 5 }).default('18:00').notNull(),
    /** Unpaid break inside the shift, deducted from worked hours. */
    breakMinutes: integer('break_minutes').default(60).notNull(),

    /** Minutes after `startTime` that are not counted as late. */
    graceLateMinutes: integer('grace_late_minutes').default(10).notNull(),
    /** Minutes before `endTime` that are not counted as an early exit. */
    graceEarlyMinutes: integer('grace_early_minutes').default(10).notNull(),

    /** Worked minutes at or above this count as a full day. */
    fullDayMinutes: integer('full_day_minutes').default(480).notNull(),
    /** Worked minutes at or above this — but below full — count as a half day. */
    halfDayMinutes: integer('half_day_minutes').default(240).notNull(),

    /**
     * Weekly offs as day-of-week numbers, 0 = Sunday. Most Indian tenants run
     * [0]; a six-day week with alternate Saturdays adds the two fields below
     * rather than needing a row per week.
     */
    weeklyOffDays: jsonb('weekly_off_days').$type<number[]>().default([0]).notNull(),
    /** The day that is off only on some weeks, e.g. 6 for Saturday. Null when there is none. */
    alternateOffDay: integer('alternate_off_day'),
    /** Which occurrences of that day are off within the month, e.g. [1, 3] for 1st and 3rd. */
    alternateOffWeeks: jsonb('alternate_off_weeks').$type<number[]>().default([]).notNull(),

    /** Overtime is only counted past this many minutes beyond the shift. */
    overtimeAfterMinutes: integer('overtime_after_minutes').default(30).notNull(),

    isDefault: boolean('is_default').default(false).notNull(),
  },
  (table) => [
    ...masterIndexes(table, 'shifts'),
    uniqueIndex('shifts_tenant_default_idx')
      .on(table.tenantId)
      .where(sql`is_default = true and deleted_at is null`),
  ],
);

/* ------------------------------------------------------------------ */
/* Overtime types (spec §28, §31)                                       */
/* ------------------------------------------------------------------ */

/**
 * How an overtime type turns hours into money.
 *
 *   MULTIPLIER_OF_HOURLY  the employee's own hourly rate times a multiplier
 *   FLAT_PER_HOUR         a fixed amount per hour, regardless of salary
 */
export const overtimeBasisEnum = pgEnum('overtime_basis', ['MULTIPLIER_OF_HOURLY', 'FLAT_PER_HOUR']);

/**
 * An overtime type and its rate.
 *
 * The rate lives here, as configuration, rather than as a constant in the
 * payroll engine (§31 — "do not hardcode legal rates"). Statutory overtime in
 * India is commonly twice the ordinary rate, but that is a number a tenant
 * states for itself: the multiplier ships at 1 so that nothing is silently
 * assumed, and setup has to make the choice deliberately.
 *
 * Separate types are how different rates for a normal day, a weekly off and a
 * public holiday are expressed — one type each, each with its own rate.
 */
export const overtimeTypes = pgTable(
  'overtime_types',
  {
    ...masterColumns(),
    calculationBasis: overtimeBasisEnum('calculation_basis').default('MULTIPLIER_OF_HOURLY').notNull(),
    /** Applied to the hourly rate for MULTIPLIER_OF_HOURLY. */
    multiplier: numeric('multiplier', { precision: 6, scale: 2 }).default('1').notNull(),
    /** Used instead of the multiplier for FLAT_PER_HOUR. */
    flatRatePerHour: numeric('flat_rate_per_hour', { precision: 12, scale: 2 }),
    /** Claims beyond this many minutes in a day are refused. 0 means no cap. */
    maxMinutesPerDay: integer('max_minutes_per_day').default(0).notNull(),
    isDefault: boolean('is_default').default(false).notNull(),
  },
  (table) => [
    ...masterIndexes(table, 'overtime_types'),
    uniqueIndex('overtime_types_tenant_default_idx')
      .on(table.tenantId)
      .where(sql`is_default = true and deleted_at is null`),
  ],
);

/* ------------------------------------------------------------------ */
/* Leave types and their policy (spec §32–33)                           */
/* ------------------------------------------------------------------ */

/**
 * How entitlement arrives.
 *
 *   ANNUAL_LUMP_SUM   the whole quota is credited at the start of the year
 *   MONTHLY_ACCRUAL   a slice is credited each month the employee serves
 *   NONE              no entitlement at all — loss of pay, and anything else
 *                     that is granted case by case rather than earned
 */
export const leaveAccrualEnum = pgEnum('leave_accrual_method', ['ANNUAL_LUMP_SUM', 'MONTHLY_ACCRUAL', 'NONE']);

/** Who a leave type is available to. Maternity and paternity are the reason this exists. */
export const leaveGenderEnum = pgEnum('leave_applicable_gender', ['ANY', 'MALE', 'FEMALE']);

/**
 * A leave type and the rules that govern it.
 *
 * Every threshold here is configuration rather than a constant, for the same
 * reason the statutory rates are (§31): companies and jurisdictions differ, and
 * a number compiled into the engine is a number nobody can correct without a
 * release.
 *
 * Nothing is defaulted to a legally significant value. A new type arrives
 * unpaid, with no quota and no accrual, so setup has to state what the leave
 * actually is before anyone can take it.
 */
export const leaveTypes = pgTable(
  'leave_types',
  {
    ...masterColumns(),

    /** Whether the day pays. Loss of pay is a leave type with this false. */
    isPaid: boolean('is_paid').default(false).notNull(),

    accrualMethod: leaveAccrualEnum('accrual_method').default('NONE').notNull(),
    /** Days a full year earns, for ANNUAL_LUMP_SUM and as the yearly cap on accrual. */
    annualQuota: numeric('annual_quota', { precision: 6, scale: 2 }).default('0').notNull(),
    /** Days credited per completed month, for MONTHLY_ACCRUAL. */
    accrualPerMonth: numeric('accrual_per_month', { precision: 6, scale: 2 }).default('0').notNull(),

    carryForwardAllowed: boolean('carry_forward_allowed').default(false).notNull(),
    /** Cap on what crosses into the next year. 0 with carry-forward on means uncapped. */
    maxCarryForwardDays: numeric('max_carry_forward_days', { precision: 6, scale: 2 }).default('0').notNull(),
    encashmentAllowed: boolean('encashment_allowed').default(false).notNull(),

    allowHalfDay: boolean('allow_half_day').default(true).notNull(),
    /** Longest unbroken stretch allowed. 0 means no limit. */
    maxConsecutiveDays: integer('max_consecutive_days').default(0).notNull(),
    /** Days of notice required before the start date. 0 means none. */
    minNoticeDays: integer('min_notice_days').default(0).notNull(),
    /** Supporting proof is expected — a medical certificate, typically. */
    requiresDocument: boolean('requires_document').default(false).notNull(),

    /**
     * Whether a balance may go below zero.
     *
     * Off by default: letting someone take leave they have not earned is a
     * decision a company makes deliberately, not one a default should make.
     */
    allowNegativeBalance: boolean('allow_negative_balance').default(false).notNull(),
    /** Months of service before the type becomes available. Probation gating. */
    applicableAfterMonths: integer('applicable_after_months').default(0).notNull(),
    applicableGender: leaveGenderEnum('applicable_gender').default('ANY').notNull(),

    /**
     * The sandwich rule: whether a weekly off or holiday falling *between* two
     * leave days is itself counted as leave. Common in India and genuinely
     * contested, so it is stated per type rather than assumed either way.
     */
    sandwichWeeklyOff: boolean('sandwich_weekly_off').default(false).notNull(),
  },
  (table) => [...masterIndexes(table, 'leave_types')],
);

/* ------------------------------------------------------------------ */
/* Real entities                                                        */
/* ------------------------------------------------------------------ */

export const holidays = pgTable(
  'holidays',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    name: varchar('name', { length: 150 }).notNull(),
    holidayDate: date('holiday_date').notNull(),
    /** Recurs on the same day/month every year (e.g. a national holiday) rather than one calendar year only. */
    isRecurringYearly: boolean('is_recurring_yearly').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('holidays_tenant_id_idx').on(table.tenantId), index('holidays_tenant_date_idx').on(table.tenantId, table.holidayDate)],
);

export const salaryComponentTypeEnum = pgEnum('salary_component_type', ['EARNING', 'DEDUCTION']);

/** A named pay-slip line item (e.g. "Basic", "HRA", "PF") — a component master only, not a per-employee salary structure engine. */
export const salaryComponents = pgTable(
  'salary_components',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: varchar('code', { length: 30 }).notNull(),
    name: varchar('name', { length: 150 }).notNull(),
    componentType: salaryComponentTypeEnum('component_type').notNull(),

    /*
     * Defaults a salary structure inherits when this component is added to it
     * (§20). The structure stores its own copy of every one of these, so
     * changing a default here never rewrites a structure already approved.
     */
    /** Company cost paid on top of gross, e.g. the employer PF share. */
    isEmployerContribution: boolean('is_employer_contribution').default(false).notNull(),
    /** Computed by the statutory engine rather than typed into a structure. */
    isStatutory: boolean('is_statutory').default(false).notNull(),
    /** Counts toward the wage base PF / ESI are calculated on. */
    partOfPfWages: boolean('part_of_pf_wages').default(false).notNull(),
    partOfEsiWages: boolean('part_of_esi_wages').default(false).notNull(),
    /** Reduced proportionally by loss of pay. Fixed reimbursements usually are not. */
    proRataOnLop: boolean('pro_rata_on_lop').default(true).notNull(),
    /** Forms part of taxable income for TDS. */
    isTaxable: boolean('is_taxable').default(true).notNull(),
    /** Order on the payslip, so Basic precedes HRA regardless of insertion order. */
    displayOrder: integer('display_order').default(0).notNull(),

    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('salary_components_tenant_id_idx').on(table.tenantId)],
);
