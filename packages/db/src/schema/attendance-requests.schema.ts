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
} from 'drizzle-orm/pg-core';

import { attendance } from './attendance.schema';
import { employees } from './employees.schema';
import { overtimeTypes } from './hrms.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/**
 * On-duty, permission and overtime (spec §28).
 *
 * All three are requests against attendance that somebody has to approve, and
 * all three share one rule: raising a request changes nothing. Only the
 * approval writes through, and it writes through the same grading path the
 * register itself uses, so an approval can never produce a day the register
 * could not have produced (§72 — "AI must never make an employment decision
 * automatically"; nor, for the same reason, may a form).
 */

/** The shared lifecycle. Nothing moves out of PENDING without a person. */
export const requestStatusEnum = pgEnum('hr_request_status', ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']);

/* ------------------------------------------------------------------ */
/* On duty                                                             */
/* ------------------------------------------------------------------ */

/** Why the employee was away from their usual place of work. */
export const onDutyPurposeEnum = pgEnum('hr_on_duty_purpose', [
  'CLIENT_VISIT',
  'SITE_WORK',
  'TRAINING',
  'OFFICIAL_TRAVEL',
  'OTHER',
]);

/** Whether the whole day was on duty, or only one half of it. */
export const dayPortionEnum = pgEnum('hr_day_portion', ['FULL_DAY', 'FIRST_HALF', 'SECOND_HALF']);

export const onDutyRequests = pgTable(
  'hr_on_duty_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),

    /** From the OD series; allocated once, inside the creating transaction. */
    documentNumber: varchar('document_number', { length: 50 }).notNull(),

    fromDate: date('from_date').notNull(),
    toDate: date('to_date').notNull(),
    /** Only meaningful for a single-day request; a range is always full days. */
    dayPortion: dayPortionEnum('day_portion').default('FULL_DAY').notNull(),

    purpose: onDutyPurposeEnum('purpose').default('CLIENT_VISIT').notNull(),
    location: varchar('location', { length: 200 }),
    reason: text('reason').notNull(),

    /**
     * Working days the request actually covers, weekly offs and holidays
     * excluded. Stored because it is what the approver is agreeing to, and
     * recomputing it later against a changed calendar would silently restate
     * a decision somebody already made.
     */
    workingDays: numeric('working_days', { precision: 5, scale: 2 }).default('0').notNull(),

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
    index('hr_on_duty_tenant_idx').on(table.tenantId),
    index('hr_on_duty_status_idx').on(table.tenantId, table.status),
    index('hr_on_duty_employee_idx').on(table.tenantId, table.employeeId, table.fromDate),
    uniqueIndex('hr_on_duty_number_idx').on(table.tenantId, table.documentNumber),
  ],
);

/* ------------------------------------------------------------------ */
/* Permission (short time off inside a shift)                          */
/* ------------------------------------------------------------------ */

export const permissionRequests = pgTable(
  'hr_permission_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),

    documentNumber: varchar('document_number', { length: 50 }).notNull(),

    permissionDate: date('permission_date').notNull(),
    /** Wall-clock times inside the shift, HH:MM. */
    fromTime: varchar('from_time', { length: 5 }).notNull(),
    toTime: varchar('to_time', { length: 5 }).notNull(),
    /** Derived from the two times on the way in, so every reader agrees. */
    minutes: integer('minutes').notNull(),

    reason: text('reason').notNull(),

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
    index('hr_permission_tenant_idx').on(table.tenantId),
    index('hr_permission_status_idx').on(table.tenantId, table.status),
    index('hr_permission_employee_idx').on(table.tenantId, table.employeeId, table.permissionDate),
    uniqueIndex('hr_permission_number_idx').on(table.tenantId, table.documentNumber),
  ],
);

/* ------------------------------------------------------------------ */
/* Overtime claims                                                     */
/* ------------------------------------------------------------------ */

export const overtimeClaims = pgTable(
  'hr_overtime_claims',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),

    documentNumber: varchar('document_number', { length: 50 }).notNull(),

    overtimeDate: date('overtime_date').notNull(),
    /** The day being claimed against; null only if the day was never rostered. */
    attendanceId: uuid('attendance_id').references(() => attendance.id),

    overtimeTypeId: uuid('overtime_type_id')
      .notNull()
      .references(() => overtimeTypes.id),

    /** What the register measured, copied at the time the claim was raised. */
    recordedMinutes: integer('recorded_minutes').default(0).notNull(),
    /** What the employee is asking to be paid for. */
    claimedMinutes: integer('claimed_minutes').notNull(),
    /** What the approver allowed — may be less than claimed, never more. */
    approvedMinutes: integer('approved_minutes'),

    /*
     * The rate as it stood when the claim was decided, snapshotted. Editing an
     * overtime type afterwards changes what future claims are worth and
     * nothing about this one (§74).
     */
    rateBasis: varchar('rate_basis', { length: 30 }),
    rateMultiplier: numeric('rate_multiplier', { precision: 6, scale: 2 }),
    rateFlatPerHour: numeric('rate_flat_per_hour', { precision: 12, scale: 2 }),

    reason: text('reason'),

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
    index('hr_overtime_tenant_idx').on(table.tenantId),
    index('hr_overtime_status_idx').on(table.tenantId, table.status),
    index('hr_overtime_employee_idx').on(table.tenantId, table.employeeId, table.overtimeDate),
    uniqueIndex('hr_overtime_number_idx').on(table.tenantId, table.documentNumber),
    /*
     * One live claim per employee per day. Two approved claims for the same
     * evening would pay the same hours twice, which no amount of care further
     * down the pipeline can undo.
     */
    uniqueIndex('hr_overtime_live_day_idx')
      .on(table.tenantId, table.employeeId, table.overtimeDate)
      .where(sql`status in ('PENDING', 'APPROVED') and deleted_at is null`),
  ],
);
