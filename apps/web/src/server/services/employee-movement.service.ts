import { and, desc, eq, isNull, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { CreateEmployeeMovementInput, EmployeeMovementListQuery, UpdateEmployeeInput } from '@pon/shared';
import {
  branches,
  db,
  departments,
  designations,
  employeeHistory,
  employeeMovements,
  employees,
  grades,
} from '../db';
import { ConflictError } from '@/lib/http';
import { nextDocumentNumber } from './number-series.service';
import { getEmployeeById, updateEmployee } from './employee.service';

function notDeleted() {
  return isNull(employeeMovements.deletedAt);
}

// Each master is joined twice — once for the "from" value, once for "to" —
// so the printed row can read "Software Engineer → Senior Software Engineer"
// rather than forcing a second lookup per movement.
const fromDesignation = alias(designations, 'from_designation');
const toDesignation = alias(designations, 'to_designation');
const fromGrade = alias(grades, 'from_grade');
const toGrade = alias(grades, 'to_grade');
const fromDepartment = alias(departments, 'from_department');
const toDepartment = alias(departments, 'to_department');
const fromBranch = alias(branches, 'from_branch');
const toBranch = alias(branches, 'to_branch');
const fromManager = alias(employees, 'from_manager');
const toManager = alias(employees, 'to_manager');

function selectMovements() {
  return db
    .select({
      movement: employeeMovements,
      employeeCode: employees.employeeCode,
      employeeFirstName: employees.firstName,
      employeeLastName: employees.lastName,
      fromDesignationName: fromDesignation.name,
      toDesignationName: toDesignation.name,
      fromGradeName: fromGrade.name,
      toGradeName: toGrade.name,
      fromDepartmentName: fromDepartment.name,
      toDepartmentName: toDepartment.name,
      fromBranchName: fromBranch.name,
      toBranchName: toBranch.name,
      fromManagerFirstName: fromManager.firstName,
      fromManagerLastName: fromManager.lastName,
      toManagerFirstName: toManager.firstName,
      toManagerLastName: toManager.lastName,
    })
    .from(employeeMovements)
    .innerJoin(employees, eq(employees.id, employeeMovements.employeeId))
    .leftJoin(fromDesignation, eq(fromDesignation.id, employeeMovements.fromDesignationId))
    .leftJoin(toDesignation, eq(toDesignation.id, employeeMovements.toDesignationId))
    .leftJoin(fromGrade, eq(fromGrade.id, employeeMovements.fromGradeId))
    .leftJoin(toGrade, eq(toGrade.id, employeeMovements.toGradeId))
    .leftJoin(fromDepartment, eq(fromDepartment.id, employeeMovements.fromDepartmentId))
    .leftJoin(toDepartment, eq(toDepartment.id, employeeMovements.toDepartmentId))
    .leftJoin(fromBranch, eq(fromBranch.id, employeeMovements.fromBranchId))
    .leftJoin(toBranch, eq(toBranch.id, employeeMovements.toBranchId))
    .leftJoin(fromManager, eq(fromManager.id, employeeMovements.fromReportingManagerId))
    .leftJoin(toManager, eq(toManager.id, employeeMovements.toReportingManagerId));
}

/**
 * Records an applied change to an employee's designation, grade, department,
 * branch or reporting manager (spec's Employee Movement — promotions,
 * transfers, grade changes).
 *
 * Deliberately immediate, not effective-dated: `effectiveDate` is what the
 * change is dated to (a mid-month promotion, say), not a scheduler — there
 * is no "pending, applies later" state. The employee row is updated through
 * the same `updateEmployee` every other edit goes through, so masters
 * validation, self-reporting and audit fields stay identical; the movement
 * row and a matching `employeeHistory` entry (so it also shows on the
 * employee's own timeline) are then written together.
 */
export async function createEmployeeMovement(tenantId: string, input: CreateEmployeeMovementInput, userId: string) {
  const before = await getEmployeeById(tenantId, input.employeeId);

  const changes: Pick<UpdateEmployeeInput, 'designationId' | 'gradeId' | 'departmentId' | 'branchId' | 'reportingManagerId'> = {};
  if (input.toDesignationId) changes.designationId = input.toDesignationId;
  if (input.toGradeId) changes.gradeId = input.toGradeId;
  if (input.toDepartmentId) changes.departmentId = input.toDepartmentId;
  if (input.toBranchId) changes.branchId = input.toBranchId;
  if (input.toReportingManagerId) changes.reportingManagerId = input.toReportingManagerId;

  await updateEmployee(tenantId, input.employeeId, changes, userId);

  return db.transaction(async (tx) => {
    const documentNumber = await nextDocumentNumber(tx, tenantId, 'EMPLOYEE_MOVEMENT');

    const [movement] = await tx
      .insert(employeeMovements)
      .values({
        tenantId,
        documentNumber,
        employeeId: input.employeeId,
        movementType: input.movementType,
        effectiveDate: input.effectiveDate,
        fromDesignationId: before.designationId,
        toDesignationId: input.toDesignationId ?? before.designationId,
        fromGradeId: before.gradeId,
        toGradeId: input.toGradeId ?? before.gradeId,
        fromDepartmentId: before.departmentId,
        toDepartmentId: input.toDepartmentId ?? before.departmentId,
        fromBranchId: before.branchId,
        toBranchId: input.toBranchId ?? before.branchId,
        fromReportingManagerId: before.reportingManagerId,
        toReportingManagerId: input.toReportingManagerId ?? before.reportingManagerId,
        remarks: input.remarks,
        createdBy: userId,
      })
      .returning();
    if (!movement) throw new ConflictError('Failed to record the movement');

    await tx.insert(employeeHistory).values({
      tenantId,
      employeeId: input.employeeId,
      eventType: input.movementType,
      description: `${documentNumber} recorded`,
      effectiveDate: input.effectiveDate,
      recordedBy: userId,
    });

    return movement;
  });
}

export async function listEmployeeMovements(tenantId: string, query: EmployeeMovementListQuery) {
  const conditions: SQL[] = [eq(employeeMovements.tenantId, tenantId), notDeleted()];
  if (query.employeeId) conditions.push(eq(employeeMovements.employeeId, query.employeeId));
  if (query.movementType) conditions.push(eq(employeeMovements.movementType, query.movementType));
  const where = and(...conditions);

  const rows = await selectMovements()
    .where(where)
    .orderBy(desc(employeeMovements.effectiveDate), desc(employeeMovements.createdAt))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);

  const items = rows.map(({ movement, ...joined }) => ({ ...movement, ...joined }));
  return { items, page: query.page, pageSize: query.pageSize };
}
