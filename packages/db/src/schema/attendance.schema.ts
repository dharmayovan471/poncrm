import { sql } from 'drizzle-orm';
import {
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
  boolean,
} from 'drizzle-orm/pg-core';

import { employees } from './employees.schema';
import { shifts } from './hrms.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/* ------------------------------------------------------------------ */
/* Shift assignment (spec §25)                                          */
/* ------------------------------------------------------------------ */

/**
 * Which shift an employee works, from a date.
 *
 * Effective-dated for the same reason salary structures are: moving someone
 * from the general shift to nights in October must not change how September's
 * attendance was judged. The previous assignment is closed the day before the
 * new one starts and kept.
 */
export const shiftAssignments = pgTable(
  'hr_shift_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),
    shiftId: uuid('shift_id')
      .notNull()
      .references(() => shifts.id),

    effectiveFrom: date('effective_from').notNull(),
    /** Null while this is the assignment in force. */
    effectiveTo: date('effective_to'),
    remarks: text('remarks'),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('hr_shift_assignments_tenant_idx').on(table.tenantId),
    index('hr_shift_assignments_employee_idx').on(table.tenantId, table.employeeId, table.effectiveFrom),
    /* One open assignment per employee — the same guard the salary structure uses. */
    uniqueIndex('hr_shift_assignments_current_idx')
      .on(table.tenantId, table.employeeId)
      .where(sql`effective_to is null and deleted_at is null`),
  ],
);

/* ------------------------------------------------------------------ */
/* Attendance (spec §26–27)                                             */
/* ------------------------------------------------------------------ */

/**
 * What a day counted as.
 *
 * NOT_MARKED is the state a generated roster day starts in — it is explicitly
 * different from ABSENT, because "nobody has told us yet" and "they did not
 * come in" pay differently and a payroll run must be able to refuse the former.
 */
export const attendanceStatusEnum = pgEnum('hr_attendance_status', [
  'NOT_MARKED',
  'PRESENT',
  'HALF_DAY',
  'ABSENT',
  'WEEKLY_OFF',
  'HOLIDAY',
  'ON_LEAVE',
  'ON_OD',
]);

/** Where the record came from, so a manual override is distinguishable from a device punch. */
export const attendanceSourceEnum = pgEnum('hr_attendance_source', [
  'SYSTEM',
  'MANUAL',
  'BIOMETRIC',
  'MOBILE',
  'IMPORT',
]);

export const attendance = pgTable(
  'hr_attendance',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),

    attendanceDate: date('attendance_date').notNull(),

    /*
     * The shift this day was judged against, snapshotted. The FK is kept for
     * reporting, but every figure below was computed from the copies — editing
     * a shift master never silently re-grades attendance already marked (§26).
     */
    shiftId: uuid('shift_id').references(() => shifts.id),
    shiftCode: varchar('shift_code', { length: 50 }),
    shiftStartTime: varchar('shift_start_time', { length: 5 }),
    shiftEndTime: varchar('shift_end_time', { length: 5 }),

    status: attendanceStatusEnum('status').default('NOT_MARKED').notNull(),
    source: attendanceSourceEnum('source').default('SYSTEM').notNull(),

    checkIn: timestamp('check_in', { withTimezone: true }),
    checkOut: timestamp('check_out', { withTimezone: true }),

    /** Time on the clock less the shift's unpaid break. */
    workedMinutes: integer('worked_minutes').default(0).notNull(),
    lateMinutes: integer('late_minutes').default(0).notNull(),
    earlyOutMinutes: integer('early_out_minutes').default(0).notNull(),
    /** Minutes beyond the shift and past its overtime threshold. Claiming them is a separate approval (§28). */
    overtimeMinutes: integer('overtime_minutes').default(0).notNull(),
    /**
     * Approved short permission on this day (§28).
     *
     * Kept on the day rather than only on the request, because payroll asks the
     * register what a day was worth and should not have to join three request
     * tables to find out.
     */
    permissionMinutes: integer('permission_minutes').default(0).notNull(),

    /**
     * What payroll consumes: 1.00, 0.50 or 0.00.
     *
     * Stored rather than derived from `status` at payroll time, so a run months
     * later reproduces exactly what was approved, even if the half-day rule on
     * the shift has since changed.
     */
    payableDays: numeric('payable_days', { precision: 4, scale: 2 }).default('0').notNull(),

    remarks: text('remarks'),

    /*
     * Locked once the period is closed or payroll has consumed it (§29 — "once
     * locked, do not allow direct editing"). A change after this point goes
     * through a correction request, which writes a new row's worth of history
     * rather than overwriting this one.
     */
    isLocked: boolean('is_locked').default(false).notNull(),
    lockedBy: uuid('locked_by').references(() => users.id),
    lockedAt: timestamp('locked_at', { withTimezone: true }),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('hr_attendance_tenant_idx').on(table.tenantId),
    index('hr_attendance_date_idx').on(table.tenantId, table.attendanceDate),
    index('hr_attendance_employee_idx').on(table.tenantId, table.employeeId, table.attendanceDate),
    index('hr_attendance_status_idx').on(table.tenantId, table.status),
    /* One row per employee per day — this is what makes a re-run of the roster generator idempotent. */
    uniqueIndex('hr_attendance_day_idx')
      .on(table.tenantId, table.employeeId, table.attendanceDate)
      .where(sql`deleted_at is null`),
  ],
);

/* ------------------------------------------------------------------ */
/* Attendance corrections (spec §27)                                    */
/* ------------------------------------------------------------------ */

export const attendanceCorrectionStatusEnum = pgEnum('hr_attendance_correction_status', [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
]);

/**
 * A request to change a day that has already been marked.
 *
 * Kept as its own row rather than as an edit-in-place so the original stands
 * and the reason, approver and decision are all on record — the audit trail an
 * attendance dispute actually needs.
 */
export const attendanceCorrections = pgTable(
  'hr_attendance_corrections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    attendanceId: uuid('attendance_id')
      .notNull()
      .references(() => attendance.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),

    attendanceDate: date('attendance_date').notNull(),

    /** What the day said when the request was raised. */
    previousStatus: attendanceStatusEnum('previous_status').notNull(),
    previousCheckIn: timestamp('previous_check_in', { withTimezone: true }),
    previousCheckOut: timestamp('previous_check_out', { withTimezone: true }),

    /** What it is being asked to say. */
    requestedStatus: attendanceStatusEnum('requested_status').notNull(),
    requestedCheckIn: timestamp('requested_check_in', { withTimezone: true }),
    requestedCheckOut: timestamp('requested_check_out', { withTimezone: true }),

    reason: text('reason').notNull(),
    status: attendanceCorrectionStatusEnum('status').default('PENDING').notNull(),

    decidedBy: uuid('decided_by').references(() => users.id),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionRemarks: text('decision_remarks'),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('hr_attendance_corrections_tenant_idx').on(table.tenantId),
    index('hr_attendance_corrections_status_idx').on(table.tenantId, table.status),
    index('hr_attendance_corrections_employee_idx').on(table.tenantId, table.employeeId, table.attendanceDate),
    /* One request in flight per day — a queue of competing edits has no defined outcome. */
    uniqueIndex('hr_attendance_corrections_pending_idx')
      .on(table.tenantId, table.attendanceId)
      .where(sql`status = 'PENDING'`),
  ],
);

/* ------------------------------------------------------------------ */
/* Period locks (spec §29)                                              */
/* ------------------------------------------------------------------ */

/**
 * A closed attendance month.
 *
 * Separate from the per-row `isLocked` flag: this is what stops a *new* row
 * being inserted into a period that has already been paid, which a per-row flag
 * by definition cannot do.
 */
export const attendancePeriodLocks = pgTable(
  'hr_attendance_period_locks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),

    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),

    lockedBy: uuid('locked_by').references(() => users.id),
    lockedAt: timestamp('locked_at', { withTimezone: true }).defaultNow().notNull(),
    /** Set when the lock is lifted; the row is kept so the reopen is on record. */
    unlockedBy: uuid('unlocked_by').references(() => users.id),
    unlockedAt: timestamp('unlocked_at', { withTimezone: true }),
    remarks: text('remarks'),
  },
  (table) => [
    index('hr_attendance_period_locks_tenant_idx').on(table.tenantId),
    uniqueIndex('hr_attendance_period_locks_active_idx')
      .on(table.tenantId, table.periodStart, table.periodEnd)
      .where(sql`unlocked_at is null`),
  ],
);
