import { pgEnum, pgTable, date, index, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { designations, grades } from './hrms.schema';
import { branches, departments } from './org-structure.schema';
import { employees } from './employees.schema';
import { tenants } from './tenants.schema';

/**
 * How the movement is classified for reporting — the actual effect (which
 * fields moved) is read from which `from*`/`to*` columns differ, not from
 * this label. A movement can touch more than one field at once (a promotion
 * often carries a grade AND a department change), so this names the primary
 * reason rather than gating which columns may be set.
 */
export const employeeMovementTypeEnum = pgEnum('employee_movement_type', [
  'PROMOTION',
  'TRANSFER',
  'DESIGNATION_CHANGE',
  'GRADE_CHANGE',
  'DEPARTMENT_CHANGE',
  'REPORTING_CHANGE',
  'OTHER',
]);

/**
 * An applied change to an employee's designation, grade, department, branch
 * or reporting manager — spec's "Employee Movement" (promotions, transfers,
 * grade changes).
 *
 * Deliberately immediate, not effective-dated: `createMovement` snapshots the
 * employee's current values as the `from*` columns, writes the `to*` values
 * straight onto the employee row in the same transaction, and this row is
 * the permanent record of that change. `effectiveDate` is descriptive (what
 * date the change is dated to, e.g. for a mid-month promotion) rather than a
 * scheduler — there is no "pending, applies later" state.
 */
export const employeeMovements = pgTable(
  'employee_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    documentNumber: varchar('document_number', { length: 30 }).notNull(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),
    movementType: employeeMovementTypeEnum('movement_type').notNull(),
    effectiveDate: date('effective_date').notNull(),

    fromDesignationId: uuid('from_designation_id').references(() => designations.id),
    toDesignationId: uuid('to_designation_id').references(() => designations.id),
    fromGradeId: uuid('from_grade_id').references(() => grades.id),
    toGradeId: uuid('to_grade_id').references(() => grades.id),
    fromDepartmentId: uuid('from_department_id').references(() => departments.id),
    toDepartmentId: uuid('to_department_id').references(() => departments.id),
    fromBranchId: uuid('from_branch_id').references(() => branches.id),
    toBranchId: uuid('to_branch_id').references(() => branches.id),
    /** Self-referencing via `employees`, so no `AnyPgColumn` cast is needed here — unlike `employees.reportingManagerId`, this table isn't the one being self-referenced. */
    fromReportingManagerId: uuid('from_reporting_manager_id').references(() => employees.id),
    toReportingManagerId: uuid('to_reporting_manager_id').references(() => employees.id),

    remarks: text('remarks'),

    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('employee_movements_tenant_id_idx').on(table.tenantId),
    index('employee_movements_tenant_employee_idx').on(table.tenantId, table.employeeId),
    uniqueIndex('employee_movements_tenant_number_idx').on(table.tenantId, table.documentNumber),
  ],
);
