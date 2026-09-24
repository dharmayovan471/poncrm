import { and, desc, eq, inArray } from 'drizzle-orm';
import { db, branches, departments, designations, employees, grades } from '../db';
import type { EmployeeListQuery } from '@pon/shared';
import { buildEmployeeFilterConditions } from './employee.service';

const CSV_COLUMNS = [
  'employeeCode',
  'displayName',
  'firstName',
  'lastName',
  'departmentName',
  'designationName',
  'gradeName',
  'branchName',
  'joiningDate',
  'mobile',
  'officialEmail',
] as const;

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = value instanceof Date ? value.toISOString() : String(value);
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

/** Employee Register's "Export" — mirrors `exportLeadsCsv`: same filter conditions as the list, optionally narrowed to a bulk-action-bar selection. */
export async function exportEmployeesCsv(tenantId: string, query: EmployeeListQuery, ids?: string[]): Promise<string> {
  const scoped = await buildEmployeeFilterConditions(tenantId, query);
  if (!scoped) return `${CSV_COLUMNS.join(',')}\n`;
  const where = ids && ids.length > 0 ? and(scoped, inArray(employees.id, ids)) : scoped;

  const joined = await db
    .select({
      employee: employees,
      departmentName: departments.name,
      designationName: designations.name,
      gradeName: grades.name,
      branchName: branches.name,
    })
    .from(employees)
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(designations, eq(designations.id, employees.designationId))
    .leftJoin(grades, eq(grades.id, employees.gradeId))
    .leftJoin(branches, eq(branches.id, employees.branchId))
    .where(where)
    .orderBy(desc(employees.createdAt))
    .limit(5000);
  const rows = joined.map(({ employee, ...master }) => ({ ...employee, ...master }));

  const header = CSV_COLUMNS.join(',');
  const body = rows.map((row) => CSV_COLUMNS.map((col) => csvEscape((row as Record<string, unknown>)[col])).join(',')).join('\n');
  return `${header}\n${body}\n`;
}
