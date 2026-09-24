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

import { dayPortionEnum, requestStatusEnum } from './attendance-requests.schema';
import { employees } from './employees.schema';
import { employeeCategories, grades, leaveTypes } from './hrms.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/**
 * Leave (spec §32–34).
 *
 * The governing idea is that a balance is never simply overwritten. Every
 * movement — an opening figure, a monthly accrual, a day taken, a cancellation,
 * an encashment, a manual correction — is a row in the ledger, and the balance
 * is the running total those rows produce. When somebody asks in March why
 * their balance is 4.5 and not 6, the answer is a list of rows rather than an
 * assurance.
 *
 * The balance table is kept alongside the ledger as the figure reads and locks
 * against, because every application has to check it under a row lock and
 * summing a year of ledger rows on each one would not hold up.
 */

/* ------------------------------------------------------------------ */
/* Balances                                                            */
/* ------------------------------------------------------------------ */

export const leaveBalances = pgTable(
  'hr_leave_balances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),
    leaveTypeId: uuid('leave_type_id')
      .notNull()
      .references(() => leaveTypes.id),

    /** The leave year this balance belongs to, as a plain calendar year. */
    year: integer('year').notNull(),

    /** Brought in from the previous year, within that type's carry-forward cap. */
    openingBalance: numeric('opening_balance', { precision: 8, scale: 2 }).default('0').notNull(),
    /** Earned this year, whether in one credit or month by month. */
    accrued: numeric('accrued', { precision: 8, scale: 2 }).default('0').notNull(),
    /** Consumed by approved leave. */
    taken: numeric('taken', { precision: 8, scale: 2 }).default('0').notNull(),
    /** Paid out rather than taken. */
    encashed: numeric('encashed', { precision: 8, scale: 2 }).default('0').notNull(),
    /** Manual corrections, positive or negative, each one on the ledger. */
    adjusted: numeric('adjusted', { precision: 8, scale: 2 }).default('0').notNull(),
    /**
     * Held against approved-but-not-yet-taken future leave.
     *
     * Kept apart from `taken` so a balance can say what is genuinely free
     * today: leave approved for December is not available to spend in June.
     */
    reserved: numeric('reserved', { precision: 8, scale: 2 }).default('0').notNull(),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('hr_leave_balances_tenant_idx').on(table.tenantId),
    index('hr_leave_balances_employee_idx').on(table.tenantId, table.employeeId, table.year),
    /* One balance per employee, per type, per year — the row every application locks. */
    uniqueIndex('hr_leave_balances_unique_idx').on(table.tenantId, table.employeeId, table.leaveTypeId, table.year),
  ],
);

/* ------------------------------------------------------------------ */
/* Ledger                                                              */
/* ------------------------------------------------------------------ */

/** Why a balance moved. Every row in the ledger carries one of these. */
export const leaveLedgerReasonEnum = pgEnum('hr_leave_ledger_reason', [
  'OPENING',
  'CARRY_FORWARD',
  'ACCRUAL',
  'LEAVE_APPROVED',
  'LEAVE_CANCELLED',
  'ENCASHMENT',
  'ADJUSTMENT',
  'LAPSED',
]);

/**
 * Every movement of every balance, append-only.
 *
 * Rows are never updated or deleted — a correction is another row. That is what
 * makes the trail worth having, and it is the same rule salary structures and
 * attendance corrections follow.
 */
export const leaveLedger = pgTable(
  'hr_leave_ledger',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),
    leaveTypeId: uuid('leave_type_id')
      .notNull()
      .references(() => leaveTypes.id),
    year: integer('year').notNull(),

    reason: leaveLedgerReasonEnum('reason').notNull(),
    /** Positive credits the balance, negative debits it. */
    days: numeric('days', { precision: 8, scale: 2 }).notNull(),
    /** The balance after this row, so the trail reads without re-summing. */
    balanceAfter: numeric('balance_after', { precision: 8, scale: 2 }).notNull(),

    /** The leave request this row came from, when it came from one. */
    leaveRequestId: uuid('leave_request_id'),
    notes: text('notes'),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('hr_leave_ledger_tenant_idx').on(table.tenantId),
    index('hr_leave_ledger_employee_idx').on(table.tenantId, table.employeeId, table.year),
    index('hr_leave_ledger_request_idx').on(table.leaveRequestId),
  ],
);

/* ------------------------------------------------------------------ */
/* Requests                                                            */
/* ------------------------------------------------------------------ */

export const leaveRequests = pgTable(
  'hr_leave_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),
    leaveTypeId: uuid('leave_type_id')
      .notNull()
      .references(() => leaveTypes.id),

    documentNumber: varchar('document_number', { length: 50 }).notNull(),

    fromDate: date('from_date').notNull(),
    toDate: date('to_date').notNull(),
    /** Portion of the first and last day; the days between are always full. */
    fromPortion: dayPortionEnum('from_portion').default('FULL_DAY').notNull(),
    toPortion: dayPortionEnum('to_portion').default('FULL_DAY').notNull(),

    /**
     * Days this request actually costs, after weekly offs, holidays and the
     * type's sandwich rule have been applied. Frozen at the moment it is
     * raised, because it is what the approver agreed to — recomputing it later
     * against a changed calendar would restate somebody's decision.
     */
    totalDays: numeric('total_days', { precision: 6, scale: 2 }).notNull(),

    reason: text('reason').notNull(),
    /** Set when the type requires proof; the file lives in employee documents. */
    documentId: uuid('document_id'),

    /** The balance as it stood when the request was raised, for context on the queue. */
    balanceAtRequest: numeric('balance_at_request', { precision: 8, scale: 2 }),

    status: requestStatusEnum('status').default('PENDING').notNull(),
    decidedBy: uuid('decided_by').references(() => users.id),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionRemarks: text('decision_remarks'),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('hr_leave_requests_tenant_idx').on(table.tenantId),
    index('hr_leave_requests_status_idx').on(table.tenantId, table.status),
    index('hr_leave_requests_employee_idx').on(table.tenantId, table.employeeId, table.fromDate),
    uniqueIndex('hr_leave_requests_number_idx').on(table.tenantId, table.documentNumber),
  ],
);

/**
 * The individual dates a request consumes.
 *
 * Expanded when the request is raised rather than derived on the way out, so
 * approval knows exactly which days to write to the register and cancellation
 * knows exactly which to undo. It also records *why* a date inside the range
 * cost nothing, which is the question people actually ask about leave.
 */
export const leaveRequestDays = pgTable(
  'hr_leave_request_days',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    leaveRequestId: uuid('leave_request_id')
      .notNull()
      .references(() => leaveRequests.id),

    leaveDate: date('leave_date').notNull(),
    dayPortion: dayPortionEnum('day_portion').default('FULL_DAY').notNull(),
    /** 1.00, 0.50, or 0.00 for a day inside the range that does not cost. */
    days: numeric('days', { precision: 4, scale: 2 }).notNull(),
    /** "Weekly off", "Holiday: Diwali", or null for an ordinary working day. */
    excludedReason: varchar('excluded_reason', { length: 100 }),
  },
  (table) => [
    index('hr_leave_request_days_request_idx').on(table.leaveRequestId),
    uniqueIndex('hr_leave_request_days_unique_idx').on(table.leaveRequestId, table.leaveDate),
  ],
);

/* ------------------------------------------------------------------ */
/* Accrual runs                                                        */
/* ------------------------------------------------------------------ */

/**
 * A record that a month's accrual has been credited.
 *
 * Exists so running accrual twice for the same month credits nothing the second
 * time. Without it, an operator clicking twice would quietly double everyone's
 * entitlement, and the ledger would show it as two legitimate credits.
 */
export const leaveAccrualRuns = pgTable(
  'hr_leave_accrual_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    year: integer('year').notNull(),
    month: integer('month').notNull(),
    /** Employees credited, and the total days that went out. */
    employeesCredited: integer('employees_credited').default(0).notNull(),
    daysCredited: numeric('days_credited', { precision: 10, scale: 2 }).default('0').notNull(),

    runBy: uuid('run_by').references(() => users.id),
    runAt: timestamp('run_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('hr_leave_accrual_runs_tenant_idx').on(table.tenantId),
    uniqueIndex('hr_leave_accrual_runs_period_idx').on(table.tenantId, table.year, table.month),
  ],
);

/**
 * Year-end carry-forward/lapse (§32, §21 of the spec — the `carryForwardAllowed`/
 * `maxCarryForwardDays` flags on `leaveTypes` existed but nothing ever ran
 * against them until this). One row per tenant per `fromYear`, mirroring
 * `leaveAccrualRuns`'s idempotency: a year can only be closed out once, because
 * the days it moves may already have been spent by the time anyone notices a
 * mistake.
 */
export const leaveCarryForwardRuns = pgTable(
  'hr_leave_carry_forward_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    /** The year being closed out; carried days land in `fromYear + 1`'s opening balance. */
    fromYear: integer('from_year').notNull(),
    employeesProcessed: integer('employees_processed').default(0).notNull(),
    daysCarried: numeric('days_carried', { precision: 10, scale: 2 }).default('0').notNull(),
    daysLapsed: numeric('days_lapsed', { precision: 10, scale: 2 }).default('0').notNull(),

    runBy: uuid('run_by').references(() => users.id),
    runAt: timestamp('run_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('hr_leave_carry_forward_runs_tenant_idx').on(table.tenantId),
    uniqueIndex('hr_leave_carry_forward_runs_year_idx').on(table.tenantId, table.fromYear),
  ],
);

/* ------------------------------------------------------------------ */
/* Leave Policy                                                        */
/* ------------------------------------------------------------------ */

/**
 * A named bundle of which leave types apply to which segment of the
 * workforce (spec §16: "a leave policy assignable to employee categories/
 * grades"). Deliberately an *eligibility* concept only — which types this
 * segment may apply for — not a second place that overrides a leave type's
 * own numeric rules (quota, accrual, carry-forward). Those stay owned by
 * `leaveTypes` alone, so there is exactly one place a balance's arithmetic
 * can be traced to.
 *
 * `employeeCategoryId`/`gradeId` both null means "every employee" — the
 * tenant-wide default a policy-less setup already behaves as (see
 * `leave-request.service.ts`'s `applicableLeaveTypesFor`, which falls back to
 * every active leave type when no policy matches, so nothing breaks for a
 * tenant that has not configured policies at all).
 */
export const leavePolicies = pgTable(
  'hr_leave_policies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    name: varchar('name', { length: 150 }).notNull(),
    description: varchar('description', { length: 500 }),
    employeeCategoryId: uuid('employee_category_id').references(() => employeeCategories.id),
    gradeId: uuid('grade_id').references(() => grades.id),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('hr_leave_policies_tenant_idx').on(table.tenantId)],
);

/** Which leave types a policy grants — a plain membership list, no per-policy override of the type's own rules. */
export const leavePolicyItems = pgTable(
  'hr_leave_policy_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    policyId: uuid('policy_id')
      .notNull()
      .references(() => leavePolicies.id, { onDelete: 'cascade' }),
    leaveTypeId: uuid('leave_type_id')
      .notNull()
      .references(() => leaveTypes.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('hr_leave_policy_items_tenant_idx').on(table.tenantId),
    uniqueIndex('hr_leave_policy_items_policy_type_idx').on(table.policyId, table.leaveTypeId),
  ],
);
