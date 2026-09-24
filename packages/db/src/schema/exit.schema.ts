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
import { exitReasons, exitTypes } from './hrms.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

/**
 * Exit and full-and-final settlement (spec §42–44).
 *
 * The settlement is where every other part of the module is finally reconciled:
 * salary for the days worked, leave encashed at the balance the ledger says,
 * loans recovered at what the repayment trail says is outstanding, claims still
 * unpaid, and notice pay recovered when notice was not served.
 *
 * It is computed once and then frozen, like a payslip. Recomputing it a year
 * later against today's leave policy and today's salary would produce a
 * different number for a settlement somebody has already been paid.
 */

export const exitStatusEnum = pgEnum('hr_exit_status', [
  'INITIATED',
  'IN_CLEARANCE',
  'CLEARED',
  'SETTLED',
  'CANCELLED',
]);

export const employeeExits = pgTable(
  'hr_employee_exits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),

    exitTypeId: uuid('exit_type_id').references(() => exitTypes.id),
    exitReasonId: uuid('exit_reason_id').references(() => exitReasons.id),

    /** When the employee gave notice, or the company did. */
    noticeDate: date('notice_date').notNull(),
    /** The last day they are on the payroll. */
    lastWorkingDate: date('last_working_date').notNull(),

    /*
     * Notice, in days. `required` comes from policy and is copied here so a
     * later change to that policy cannot restate a settlement already made;
     * `served` is the gap actually worked, and the shortfall is what notice pay
     * is recovered on.
     */
    noticeDaysRequired: integer('notice_days_required').default(0).notNull(),
    noticeDaysServed: integer('notice_days_served').default(0).notNull(),
    /** Waived by agreement — the shortfall stands but nothing is recovered for it. */
    noticeShortfallWaived: boolean('notice_shortfall_waived').default(false).notNull(),

    status: exitStatusEnum('status').default('INITIATED').notNull(),
    remarks: text('remarks'),

    /** Set when the employee's record is moved to an exited status. */
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('hr_employee_exits_tenant_idx').on(table.tenantId),
    index('hr_employee_exits_status_idx').on(table.tenantId, table.status),
    /*
     * One live exit per employee. Somebody who resigns, withdraws it, and
     * resigns again has two rows — but only ever one that is not cancelled.
     */
    uniqueIndex('hr_employee_exits_live_idx')
      .on(table.tenantId, table.employeeId)
      .where(sql`status <> 'CANCELLED' and deleted_at is null`),
  ],
);

/** Whether a department has signed off. */
export const clearanceStatusEnum = pgEnum('hr_clearance_status', ['PENDING', 'CLEARED', 'BLOCKED']);

/**
 * Departmental sign-off on an exit.
 *
 * A blocked item is the point: IT has not had the laptop back, or Finance is
 * still owed something. The settlement can be computed while an item is
 * blocked, but it cannot be paid — otherwise clearance is decoration.
 */
export const exitClearanceItems = pgTable(
  'hr_exit_clearance_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    exitId: uuid('exit_id')
      .notNull()
      .references(() => employeeExits.id),

    /** Free text rather than a master: who signs off differs by company. */
    department: varchar('department', { length: 100 }).notNull(),
    description: varchar('description', { length: 300 }),

    status: clearanceStatusEnum('status').default('PENDING').notNull(),
    /** What is outstanding, when the item is blocked. */
    remarks: text('remarks'),
    /** Money the department says is owed, carried into the settlement. */
    recoveryAmount: numeric('recovery_amount', { precision: 14, scale: 2 }).default('0').notNull(),

    clearedBy: uuid('cleared_by').references(() => users.id),
    clearedAt: timestamp('cleared_at', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('hr_exit_clearance_exit_idx').on(table.exitId),
    uniqueIndex('hr_exit_clearance_unique_idx').on(table.exitId, table.department),
  ],
);

/* ------------------------------------------------------------------ */
/* Full and final settlement                                           */
/* ------------------------------------------------------------------ */

export const fnfStatusEnum = pgEnum('hr_fnf_status', ['DRAFT', 'APPROVED', 'PAID', 'CANCELLED']);

export const fullAndFinalSettlements = pgTable(
  'hr_full_and_final',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    exitId: uuid('exit_id')
      .notNull()
      .references(() => employeeExits.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),

    documentNumber: varchar('document_number', { length: 50 }).notNull(),

    /* Employee details as they stood, so a reprint is unaffected by a rename. */
    employeeCode: varchar('employee_code', { length: 50 }).notNull(),
    employeeName: varchar('employee_name', { length: 200 }).notNull(),
    designation: varchar('designation', { length: 150 }),
    joiningDate: date('joining_date'),
    lastWorkingDate: date('last_working_date').notNull(),

    /** The period the settlement covers — from the last paid day to the last working day. */
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),

    /* ---- what the figures were derived from, snapshotted ---- */
    payableDays: numeric('payable_days', { precision: 6, scale: 2 }).default('0').notNull(),
    payrollDays: numeric('payroll_days', { precision: 6, scale: 2 }).default('0').notNull(),
    leaveEncashmentDays: numeric('leave_encashment_days', { precision: 8, scale: 2 }).default('0').notNull(),
    noticeShortfallDays: integer('notice_shortfall_days').default(0).notNull(),

    totalEarnings: numeric('total_earnings', { precision: 14, scale: 2 }).default('0').notNull(),
    totalDeductions: numeric('total_deductions', { precision: 14, scale: 2 }).default('0').notNull(),
    /** Negative when the employee owes the company more than is due to them. */
    netPayable: numeric('net_payable', { precision: 14, scale: 2 }).default('0').notNull(),

    status: fnfStatusEnum('status').default('DRAFT').notNull(),
    remarks: text('remarks'),

    computedBy: uuid('computed_by').references(() => users.id),
    computedAt: timestamp('computed_at', { withTimezone: true }),
    approvedBy: uuid('approved_by').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    paidBy: uuid('paid_by').references(() => users.id),
    paidAt: timestamp('paid_at', { withTimezone: true }),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('hr_fnf_tenant_idx').on(table.tenantId),
    index('hr_fnf_status_idx').on(table.tenantId, table.status),
    index('hr_fnf_employee_idx').on(table.tenantId, table.employeeId),
    uniqueIndex('hr_fnf_number_idx').on(table.tenantId, table.documentNumber),
    /* One live settlement per exit — a second would pay the same person twice. */
    uniqueIndex('hr_fnf_exit_idx')
      .on(table.exitId)
      .where(sql`status <> 'CANCELLED' and deleted_at is null`),
  ],
);

/** Where a settlement line came from, so the document explains itself. */
export const fnfItemSourceEnum = pgEnum('hr_fnf_item_source', [
  'SALARY',
  'LEAVE_ENCASHMENT',
  'REIMBURSEMENT',
  'GRATUITY',
  'BONUS',
  'NOTICE_RECOVERY',
  'LOAN_RECOVERY',
  'CLEARANCE_RECOVERY',
  'STATUTORY',
  'OTHER',
]);

export const fnfItems = pgTable(
  'hr_fnf_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    fnfId: uuid('fnf_id')
      .notNull()
      .references(() => fullAndFinalSettlements.id),

    source: fnfItemSourceEnum('source').notNull(),
    /** True for anything paid out, false for anything recovered. */
    isEarning: boolean('is_earning').notNull(),

    label: varchar('label', { length: 150 }).notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    /** "18.5 days at 1,612.90 a day" — the arithmetic, printed. */
    calculationNote: varchar('calculation_note', { length: 300 }),

    /** The loan or claim this line settles, when it settles one. */
    referenceId: uuid('reference_id'),
    referenceNumber: varchar('reference_number', { length: 50 }),

    displayOrder: integer('display_order').default(0).notNull(),
  },
  (table) => [index('hr_fnf_items_fnf_idx').on(table.fnfId)],
);
