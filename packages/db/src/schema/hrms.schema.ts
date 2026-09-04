import { boolean, date, index, pgEnum, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { masterColumns, masterIndexes } from './crm-masters.schema';
import { tenants } from './tenants.schema';

/* ------------------------------------------------------------------ */
/* Simple lookup masters — code / name / description / active          */
/* ------------------------------------------------------------------ */

export const employeeTypes = pgTable('employee_types', masterColumns(), (t) => masterIndexes(t, 'employee_types'));
export const employeeCategories = pgTable('employee_categories', masterColumns(), (t) => masterIndexes(t, 'employee_categories'));
export const designations = pgTable('designations', masterColumns(), (t) => masterIndexes(t, 'designations'));
export const grades = pgTable('grades', masterColumns(), (t) => masterIndexes(t, 'grades'));
export const employmentStatuses = pgTable('employment_statuses', masterColumns(), (t) => masterIndexes(t, 'employment_statuses'));
export const joiningTypes = pgTable('joining_types', masterColumns(), (t) => masterIndexes(t, 'joining_types'));
export const shifts = pgTable('shifts', masterColumns(), (t) => masterIndexes(t, 'shifts'));
export const leaveTypes = pgTable('leave_types', masterColumns(), (t) => masterIndexes(t, 'leave_types'));
export const leaveReasons = pgTable('leave_reasons', masterColumns(), (t) => masterIndexes(t, 'leave_reasons'));
export const attendanceStatuses = pgTable('attendance_statuses', masterColumns(), (t) => masterIndexes(t, 'attendance_statuses'));
export const attendanceTypes = pgTable('attendance_types', masterColumns(), (t) => masterIndexes(t, 'attendance_types'));
export const overtimeTypes = pgTable('overtime_types', masterColumns(), (t) => masterIndexes(t, 'overtime_types'));
export const payrollFrequencies = pgTable('payroll_frequencies', masterColumns(), (t) => masterIndexes(t, 'payroll_frequencies'));
export const bankAccountTypes = pgTable('bank_account_types', masterColumns(), (t) => masterIndexes(t, 'bank_account_types'));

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
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('salary_components_tenant_id_idx').on(table.tenantId)],
);
