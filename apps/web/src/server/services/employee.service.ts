import { and, asc, count, desc, eq, gte, ilike, isNull, lte, ne, or, type SQL } from 'drizzle-orm';
import type {
  CreateEmployeeBankAccountInput,
  CreateEmployeeEmergencyContactInput,
  CreateEmployeeInput,
  EmployeeListQuery,
  UpdateEmployeeBankAccountInput,
  UpdateEmployeeEmergencyContactInput,
  UpdateEmployeeInput,
} from '@pon/shared';
import {
  bankAccountTypes,
  branches,
  costCenters,
  db,
  departments,
  designations,
  employeeBankAccounts,
  employeeCategories,
  employeeEmergencyContacts,
  employeeHistory,
  employees,
  employeeTypes,
  employmentStatuses,
  employmentTypes,
  exitReasons,
  grades,
  joiningTypes,
  locations,
} from '../db';
import { ConflictError, NotFoundError, isUniqueViolation } from '@/lib/http';
import { allocateDocumentNumber } from './document-numbering.service';
import { assertEmployeeInScope, getEmployeeScope } from './hr-scope.service';

function notDeleted() {
  return isNull(employees.deletedAt);
}

/** Same [id, table, label] tenant-ownership pattern as customer.service.ts's assertCustomerMastersBelongToTenant. */
async function assertEmployeeMastersBelongToTenant(tenantId: string, input: Partial<CreateEmployeeInput>) {
  type MasterTable =
    | typeof departments
    | typeof designations
    | typeof grades
    | typeof branches
    | typeof locations
    | typeof employeeTypes
    | typeof employeeCategories
    | typeof employmentTypes
    | typeof employmentStatuses
    | typeof joiningTypes
    | typeof costCenters
    | typeof exitReasons;
  const checks: Array<[string | undefined, MasterTable, string]> = [
    [input.departmentId, departments, 'department'],
    [input.designationId, designations, 'designation'],
    [input.gradeId, grades, 'grade'],
    [input.branchId, branches, 'branch'],
    [input.locationId, locations, 'location'],
    [input.employeeTypeId, employeeTypes, 'employee type'],
    [input.employeeCategoryId, employeeCategories, 'employee category'],
    [input.employmentTypeId, employmentTypes, 'employment type'],
    [input.employmentStatusId, employmentStatuses, 'employment status'],
    [input.joiningTypeId, joiningTypes, 'joining type'],
    [input.costCenterId, costCenters, 'cost center'],
    [input.exitReasonId, exitReasons, 'exit reason'],
  ];
  for (const [id, table, label] of checks) {
    if (!id) continue;
    const [row] = await db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.id, id), eq(table.tenantId, tenantId), isNull(table.deletedAt)))
      .limit(1);
    if (!row) throw new ConflictError(`That ${label} does not exist`);
  }

  for (const [id, label] of [
    [input.reportingManagerId, 'reporting manager'],
    [input.hrManagerId, 'HR manager'],
  ] as const) {
    if (!id) continue;
    const [row] = await db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.id, id), eq(employees.tenantId, tenantId), notDeleted()))
      .limit(1);
    if (!row) throw new ConflictError(`That ${label} does not exist`);
  }
}

/** §64: an exit date before the join date makes no sense. */
function assertExitAfterJoining(joiningDate: string | undefined, exitDate: string | null | undefined) {
  if (!joiningDate || !exitDate) return;
  if (new Date(exitDate).getTime() < new Date(joiningDate).getTime()) {
    throw new ConflictError('Exit date cannot be before the joining date');
  }
}

/**
 * The Employee Register's filter set, shared between the paginated list and
 * the CSV export so the two always agree on what a given filter combination
 * means. Returns `null` when the caller's HR scope excludes every employee
 * (a restricted approver with no reports at all) — callers must special-case
 * that rather than pass `null` into `and()`, which would mean "no filter".
 */
export async function buildEmployeeFilterConditions(tenantId: string, query: EmployeeListQuery): Promise<SQL | null> {
  const scope = await getEmployeeScope();
  const conditions: SQL[] = [eq(employees.tenantId, tenantId), notDeleted()];
  if (!scope.unrestricted) {
    if (scope.employeeIds.length === 0) return null;
    conditions.push(or(...scope.employeeIds.map((id) => eq(employees.id, id)))!);
  }
  if (query.search) {
    conditions.push(
      or(
        ilike(employees.displayName, `%${query.search}%`),
        ilike(employees.firstName, `%${query.search}%`),
        ilike(employees.lastName, `%${query.search}%`),
        ilike(employees.employeeCode, `%${query.search}%`),
        ilike(employees.officialEmail, `%${query.search}%`),
        ilike(employees.mobile, `%${query.search}%`),
      )!,
    );
  }
  if (query.departmentId) conditions.push(eq(employees.departmentId, query.departmentId));
  if (query.designationId) conditions.push(eq(employees.designationId, query.designationId));
  if (query.branchId) conditions.push(eq(employees.branchId, query.branchId));
  if (query.locationId) conditions.push(eq(employees.locationId, query.locationId));
  if (query.gradeId) conditions.push(eq(employees.gradeId, query.gradeId));
  if (query.employeeTypeId) conditions.push(eq(employees.employeeTypeId, query.employeeTypeId));
  if (query.employeeCategoryId) conditions.push(eq(employees.employeeCategoryId, query.employeeCategoryId));
  if (query.employmentStatusId) conditions.push(eq(employees.employmentStatusId, query.employmentStatusId));
  if (query.gender) conditions.push(eq(employees.gender, query.gender));
  if (query.reportingManagerId) conditions.push(eq(employees.reportingManagerId, query.reportingManagerId));
  if (query.employmentBehaviour) conditions.push(eq(employmentStatuses.behaviour, query.employmentBehaviour));
  if (query.joiningDateFrom) conditions.push(gte(employees.joiningDate, query.joiningDateFrom));
  if (query.joiningDateTo) conditions.push(lte(employees.joiningDate, query.joiningDateTo));
  return and(...conditions)!;
}

export async function listEmployees(tenantId: string, query: EmployeeListQuery) {
  const where = await buildEmployeeFilterConditions(tenantId, query);
  if (!where) return { items: [], page: query.page, pageSize: query.pageSize, total: 0, totalPages: 1 };

  const sortColumn = {
    displayName: employees.displayName,
    employeeCode: employees.employeeCode,
    joiningDate: employees.joiningDate,
    createdAt: employees.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        employee: employees,
        departmentName: departments.name,
        designationName: designations.name,
        gradeName: grades.name,
        branchName: branches.name,
        locationName: locations.name,
        employmentStatusName: employmentStatuses.name,
        employmentBehaviour: employmentStatuses.behaviour,
      })
      .from(employees)
      .leftJoin(departments, eq(departments.id, employees.departmentId))
      .leftJoin(designations, eq(designations.id, employees.designationId))
      .leftJoin(grades, eq(grades.id, employees.gradeId))
      .leftJoin(branches, eq(branches.id, employees.branchId))
      .leftJoin(locations, eq(locations.id, employees.locationId))
      .leftJoin(employmentStatuses, eq(employmentStatuses.id, employees.employmentStatusId))
      .where(where)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(employees)
      .leftJoin(employmentStatuses, eq(employmentStatuses.id, employees.employmentStatusId))
      .where(where),
  ]);

  const items = rows.map(({ employee, ...joined }) => ({
    ...employee,
    aadhaarNumber: employee.aadhaarNumber ? maskAccountNumber(employee.aadhaarNumber) : null,
    ...joined,
  }));
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getEmployeeById(tenantId: string, id: string) {
  await assertEmployeeInScope(id);

  const [row] = await db
    .select({
      employee: employees,
      departmentName: departments.name,
      designationName: designations.name,
      gradeName: grades.name,
      branchName: branches.name,
      locationName: locations.name,
      employmentStatusName: employmentStatuses.name,
      employmentBehaviour: employmentStatuses.behaviour,
    })
    .from(employees)
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(designations, eq(designations.id, employees.designationId))
    .leftJoin(grades, eq(grades.id, employees.gradeId))
    .leftJoin(branches, eq(branches.id, employees.branchId))
    .leftJoin(locations, eq(locations.id, employees.locationId))
    .leftJoin(employmentStatuses, eq(employmentStatuses.id, employees.employmentStatusId))
    .where(and(eq(employees.id, id), eq(employees.tenantId, tenantId), notDeleted()))
    .limit(1);

  if (!row) throw new NotFoundError('Employee');

  const { employee, ...joined } = row;
  return { ...employee, aadhaarNumber: employee.aadhaarNumber ? maskAccountNumber(employee.aadhaarNumber) : null, ...joined };
}

export async function createEmployee(tenantId: string, input: CreateEmployeeInput, createdBy: string) {
  await assertEmployeeMastersBelongToTenant(tenantId, input);
  assertExitAfterJoining(input.joiningDate, input.exitDate);

  return db.transaction(async (tx) => {
    const employeeCode = input.employeeCode?.trim() || (await allocateDocumentNumber(tx, tenantId, 'EMPLOYEE'));

    const { probationPeriodDays, noticePeriodDays, ...rest } = input;
    try {
      const [employee] = await tx
        .insert(employees)
        .values({
          ...rest,
          tenantId,
          employeeCode,
          createdBy,
          ...(probationPeriodDays === undefined ? {} : { probationPeriodDays: probationPeriodDays.toFixed(0) }),
          ...(noticePeriodDays === undefined ? {} : { noticePeriodDays: noticePeriodDays.toFixed(0) }),
        })
        .returning();
      if (!employee) throw new Error('Failed to create employee');

      await tx.insert(employeeHistory).values({
        tenantId,
        employeeId: employee.id,
        eventType: 'JOINED',
        description: `Employee record created (${employeeCode})`,
        effectiveDate: input.joiningDate,
        recordedBy: createdBy,
      });

      return employee;
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictError(`Employee code "${employeeCode}" is already in use`);
      throw error;
    }
  });
}

export async function updateEmployee(tenantId: string, id: string, input: UpdateEmployeeInput, updatedBy: string) {
  const existing = await getEmployeeById(tenantId, id);
  await assertEmployeeMastersBelongToTenant(tenantId, input);
  assertExitAfterJoining(input.joiningDate ?? existing.joiningDate, input.exitDate ?? existing.exitDate);

  if (input.reportingManagerId === id) throw new ConflictError('An employee cannot report to themselves');

  const { probationPeriodDays, noticePeriodDays, ...rest } = input;
  try {
    const [updated] = await db
      .update(employees)
      .set({
        ...rest,
        updatedBy,
        updatedAt: new Date(),
        ...(probationPeriodDays === undefined ? {} : { probationPeriodDays: probationPeriodDays.toFixed(0) }),
        ...(noticePeriodDays === undefined ? {} : { noticePeriodDays: noticePeriodDays.toFixed(0) }),
      })
      .where(and(eq(employees.id, id), eq(employees.tenantId, tenantId)))
      .returning();

    return { before: existing, after: updated! };
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError('That update conflicts with an existing employee record');
    throw error;
  }
}

/** The Employee Register's bulk-action bar (Assign Department / Assign Manager / Change Status) — same per-id, keep-going-on-failure pattern as bulkUpdateLeads. */
export async function bulkUpdateEmployees(tenantId: string, ids: string[], patch: UpdateEmployeeInput, updatedBy: string) {
  const results = await Promise.all(
    ids.map(async (id) => {
      try {
        const { after } = await updateEmployee(tenantId, id, patch, updatedBy);
        return { id, success: true as const, employee: after };
      } catch (err) {
        return { id, success: false as const, message: err instanceof Error ? err.message : 'Update failed' };
      }
    }),
  );
  return { updated: results.filter((r) => r.success).length, failed: results.filter((r) => !r.success).length, results };
}

export async function deleteEmployee(tenantId: string, id: string, deletedBy: string) {
  const existing = await getEmployeeById(tenantId, id);

  const [managerOf] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(
      and(
        eq(employees.tenantId, tenantId),
        notDeleted(),
        ne(employees.id, id),
        or(eq(employees.reportingManagerId, id), eq(employees.hrManagerId, id)),
      ),
    )
    .limit(1);
  if (managerOf) throw new ConflictError('This employee is set as another employee’s manager — reassign that mapping first');

  await db
    .update(employees)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(employees.id, id), eq(employees.tenantId, tenantId)));
  return existing;
}

/* ------------------------------------------------------------------ */
/* Bank accounts — number masked by default; full value only via a     */
/* dedicated, permission-gated, audited reveal.                        */
/* ------------------------------------------------------------------ */

function maskAccountNumber(accountNumber: string): string {
  if (accountNumber.length <= 4) return '*'.repeat(accountNumber.length);
  return `${'*'.repeat(accountNumber.length - 4)}${accountNumber.slice(-4)}`;
}

export async function listEmployeeBankAccounts(tenantId: string, employeeId: string, reveal: boolean) {
  await assertEmployeeInScope(employeeId);
  const rows = await db
    .select({ account: employeeBankAccounts, accountTypeName: bankAccountTypes.name })
    .from(employeeBankAccounts)
    .leftJoin(bankAccountTypes, eq(bankAccountTypes.id, employeeBankAccounts.accountTypeId))
    .where(
      and(
        eq(employeeBankAccounts.tenantId, tenantId),
        eq(employeeBankAccounts.employeeId, employeeId),
        isNull(employeeBankAccounts.deletedAt),
      ),
    );

  return rows.map(({ account, accountTypeName }) => ({
    ...account,
    accountNumber: reveal ? account.accountNumber : maskAccountNumber(account.accountNumber),
    accountTypeName,
  }));
}

export async function createEmployeeBankAccount(
  tenantId: string,
  employeeId: string,
  input: CreateEmployeeBankAccountInput,
  createdBy: string,
) {
  await assertEmployeeInScope(employeeId);
  await getEmployeeById(tenantId, employeeId);

  return db.transaction(async (tx) => {
    if (input.isPrimary) {
      await tx
        .update(employeeBankAccounts)
        .set({ isPrimary: false, updatedBy: createdBy, updatedAt: new Date() })
        .where(and(eq(employeeBankAccounts.tenantId, tenantId), eq(employeeBankAccounts.employeeId, employeeId)));
    }
    const [row] = await tx
      .insert(employeeBankAccounts)
      .values({ ...input, tenantId, employeeId, createdBy })
      .returning();
    return row!;
  });
}

export async function updateEmployeeBankAccount(
  tenantId: string,
  employeeId: string,
  id: string,
  input: UpdateEmployeeBankAccountInput,
  updatedBy: string,
) {
  await assertEmployeeInScope(employeeId);
  const [updated] = await db
    .update(employeeBankAccounts)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(
      and(
        eq(employeeBankAccounts.id, id),
        eq(employeeBankAccounts.tenantId, tenantId),
        eq(employeeBankAccounts.employeeId, employeeId),
      ),
    )
    .returning();
  if (!updated) throw new NotFoundError('Bank account');
  return updated;
}

export async function deleteEmployeeBankAccount(tenantId: string, employeeId: string, id: string, deletedBy: string) {
  await assertEmployeeInScope(employeeId);
  const [deleted] = await db
    .update(employeeBankAccounts)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(
      and(
        eq(employeeBankAccounts.id, id),
        eq(employeeBankAccounts.tenantId, tenantId),
        eq(employeeBankAccounts.employeeId, employeeId),
      ),
    )
    .returning();
  if (!deleted) throw new NotFoundError('Bank account');
  return deleted;
}

/** Audited separately from a normal view — see EMPLOYEE_BANK_REVEAL in the route layer. */
export async function revealEmployeeBankAccounts(tenantId: string, employeeId: string) {
  return listEmployeeBankAccounts(tenantId, employeeId, true);
}

/* ------------------------------------------------------------------ */
/* Emergency contacts                                                   */
/* ------------------------------------------------------------------ */

export async function listEmployeeEmergencyContacts(tenantId: string, employeeId: string) {
  await assertEmployeeInScope(employeeId);
  return db
    .select()
    .from(employeeEmergencyContacts)
    .where(
      and(
        eq(employeeEmergencyContacts.tenantId, tenantId),
        eq(employeeEmergencyContacts.employeeId, employeeId),
        isNull(employeeEmergencyContacts.deletedAt),
      ),
    );
}

export async function createEmployeeEmergencyContact(
  tenantId: string,
  employeeId: string,
  input: CreateEmployeeEmergencyContactInput,
  createdBy: string,
) {
  await assertEmployeeInScope(employeeId);
  await getEmployeeById(tenantId, employeeId);
  const [row] = await db
    .insert(employeeEmergencyContacts)
    .values({ ...input, tenantId, employeeId, createdBy })
    .returning();
  return row!;
}

export async function updateEmployeeEmergencyContact(
  tenantId: string,
  employeeId: string,
  id: string,
  input: UpdateEmployeeEmergencyContactInput,
  updatedBy: string,
) {
  await assertEmployeeInScope(employeeId);
  const [updated] = await db
    .update(employeeEmergencyContacts)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(
      and(
        eq(employeeEmergencyContacts.id, id),
        eq(employeeEmergencyContacts.tenantId, tenantId),
        eq(employeeEmergencyContacts.employeeId, employeeId),
      ),
    )
    .returning();
  if (!updated) throw new NotFoundError('Emergency contact');
  return updated;
}

export async function deleteEmployeeEmergencyContact(tenantId: string, employeeId: string, id: string, deletedBy: string) {
  await assertEmployeeInScope(employeeId);
  const [deleted] = await db
    .update(employeeEmergencyContacts)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(
      and(
        eq(employeeEmergencyContacts.id, id),
        eq(employeeEmergencyContacts.tenantId, tenantId),
        eq(employeeEmergencyContacts.employeeId, employeeId),
      ),
    )
    .returning();
  if (!deleted) throw new NotFoundError('Emergency contact');
  return deleted;
}

/* ------------------------------------------------------------------ */
/* Employee timeline (employeeHistory) — read-only from this service;   */
/* every write goes through a dedicated event (JOINED, ONBOARDING_*,    */
/* and Phase 2-5's own event types).                                    */
/* ------------------------------------------------------------------ */

export async function listEmployeeHistory(tenantId: string, employeeId: string) {
  await assertEmployeeInScope(employeeId);
  return db
    .select()
    .from(employeeHistory)
    .where(and(eq(employeeHistory.tenantId, tenantId), eq(employeeHistory.employeeId, employeeId)))
    .orderBy(desc(employeeHistory.createdAt));
}
