import { and, asc, desc, eq, gte, ilike, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import { PERMISSIONS, type PermissionCode, type ReportDefinition, type ReportQuery } from '@pon/shared';

import {
  attendance,
  branches,
  db,
  departments,
  designations,
  employeeDocuments,
  employeeExits,
  employeeLoans,
  employees,
  employmentStatuses,
  exitReasons,
  exitTypes,
  fullAndFinalSettlements,
  leaveBalances,
  leaveRequests,
  leaveTypes,
  overtimeClaims,
  overtimeTypes,
  payrollRuns,
  payslipItems,
  payslips,
  reimbursementClaims,
} from '../../db';

/**
 * HRMS and Payroll reports (spec §46, §71).
 *
 * Every report here is additionally gated on HR_REPORT_VIEW by the report
 * routes, on top of its own permission. The statutory statements carry each
 * employee's pay, PAN and UAN, so they need PAYSLIP_VIEW — not STATUTORY_VIEW,
 * which only grants sight of the rate configuration.
 *
 * The statutory statements are read off the payslip items, never recomputed.
 * A payslip snapshots the component name, the rate and the note that produced
 * each figure, so a PF statement pulled for last March reports what was
 * actually deducted rather than what today's rates would produce — which is the
 * whole reason those snapshots exist.
 */

export interface HrReportResult {
  rows: Record<string, unknown>[];
  totals: Record<string, number>;
  total: number;
}

export interface HrReportSpec extends ReportDefinition {
  permission: PermissionCode;
  run(tenantId: string, query: ReportQuery): Promise<HrReportResult>;
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const paged = <T>(rows: T[], q: ReportQuery) => rows.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);

function sumColumns(rows: Record<string, unknown>[], keys: string[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const key of keys) {
    totals[key] = Math.round(rows.reduce((sum, row) => sum + num(row[key]), 0) * 10000) / 10000;
  }
  return totals;
}

/** Filters every employee-centred report shares. */
function employeeConditions(tenantId: string, q: ReportQuery): SQL[] {
  const c: SQL[] = [eq(employees.tenantId, tenantId), isNull(employees.deletedAt)];
  if (q.employeeId) c.push(eq(employees.id, q.employeeId));
  if (q.departmentId) c.push(eq(employees.departmentId, q.departmentId));
  if (q.branchId) c.push(eq(employees.branchId, q.branchId));
  if (q.search) {
    c.push(or(ilike(employees.employeeCode, `%${q.search}%`), ilike(employees.firstName, `%${q.search}%`))!);
  }
  return c;
}

/**
 * Which payroll runs a statement covers.
 *
 * A run id names one document; a year and month name a period; dates name a
 * span. All three are offered because the three questions get asked — "what did
 * we file for PAY-00018", "what did we owe in March", "what did we pay all year".
 */
function payrollRunConditions(tenantId: string, q: ReportQuery): SQL[] {
  const c: SQL[] = [eq(payrollRuns.tenantId, tenantId), isNull(payrollRuns.deletedAt)];
  if (q.payrollRunId) c.push(eq(payrollRuns.id, q.payrollRunId));
  if (q.year) c.push(eq(payrollRuns.year, q.year));
  if (q.month) c.push(eq(payrollRuns.month, q.month));
  if (q.dateFrom) c.push(gte(payrollRuns.periodEnd, q.dateFrom));
  if (q.dateTo) c.push(lte(payrollRuns.periodStart, q.dateTo));
  if (q.status) c.push(sql`${payrollRuns.status} = ${q.status}`);
  return c;
}

/**
 * One statutory deduction across the matching runs, read off the payslip lines.
 *
 * `codes` names the employee-side line first and the employer-side line second,
 * because a filing usually wants both halves side by side and only the payslip
 * knows what each of them was on the day.
 */
async function statutoryStatement(
  tenantId: string,
  q: ReportQuery,
  codes: { employee: string; employer?: string },
  wagesColumn: 'pfWages' | 'esiWages' | null,
) {
  const lineFor = (code: string) =>
    sql<string>`coalesce((
      select sum(pi.amount) from hr_payslip_items pi
       where pi.payslip_id = ${payslips.id} and pi.component_code = ${code}
    ), 0)`;

  const rows = await db
    .select({
      documentNumber: payrollRuns.documentNumber,
      period: sql<string>`to_char(${payrollRuns.periodStart}, 'Mon YYYY')`,
      runStatus: payrollRuns.status,
      employeeCode: payslips.employeeCode,
      employeeName: payslips.employeeName,
      pan: payslips.pan,
      uan: payslips.uan,
      payableDays: payslips.payableDays,
      grossEarnings: payslips.grossEarnings,
      wages: wagesColumn ? payslips[wagesColumn] : sql<string>`${payslips.grossEarnings}`,
      employeeAmount: lineFor(codes.employee),
      employerAmount: codes.employer ? lineFor(codes.employer) : sql<string>`0`,
      /** The arithmetic as it was recorded, so a filing can be justified line by line. */
      note: sql<string>`coalesce((
        select pi.calculation_note from hr_payslip_items pi
         where pi.payslip_id = ${payslips.id} and pi.component_code = ${codes.employee} limit 1
      ), '')`,
    })
    .from(payslips)
    .innerJoin(payrollRuns, eq(payrollRuns.id, payslips.payrollRunId))
    .innerJoin(employees, eq(employees.id, payslips.employeeId))
    .where(and(...payrollRunConditions(tenantId, q), ...employeeConditions(tenantId, q)))
    .orderBy(desc(payrollRuns.year), desc(payrollRuns.month), asc(payslips.employeeCode));

  // Nobody files a nil line for somebody the deduction never applied to.
  const contributing = rows.filter((r) => num(r.employeeAmount) > 0 || num(r.employerAmount) > 0);

  return {
    rows: paged(contributing, q),
    totals: sumColumns(contributing, ['wages', 'employeeAmount', 'employerAmount']),
    total: contributing.length,
  };
}

/* ------------------------------------------------------------------ */
/* Payroll                                                             */
/* ------------------------------------------------------------------ */

const salaryRegister: HrReportSpec = {
  id: 'salary-register',
  name: 'Salary Register',
  group: 'PAYROLL',
  description: 'Every payslip issued, with gross, deductions and net pay.',
  note: 'Figures come from the payslips themselves, so a reprint of an old period shows what was issued rather than what today’s structure would produce.',
  permission: PERMISSIONS.PAYSLIP_VIEW,
  filters: ['payrollRunId', 'year', 'month', 'dateFrom', 'dateTo', 'employeeId', 'departmentId', 'branchId', 'status', 'search'],
  columns: [
    { key: 'documentNumber', label: 'Run' },
    { key: 'period', label: 'Period' },
    { key: 'payslipNumber', label: 'Payslip No' },
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'department', label: 'Department' },
    { key: 'payableDays', label: 'Payable Days', type: 'number', total: true },
    { key: 'lopDays', label: 'LOP Days', type: 'number', total: true },
    { key: 'grossEarnings', label: 'Gross', type: 'money', total: true },
    { key: 'totalDeductions', label: 'Deductions', type: 'money', total: true },
    { key: 'netPay', label: 'Net Pay', type: 'money', total: true },
    { key: 'employerContributions', label: 'Employer Cost', type: 'money', total: true },
    { key: 'runStatus', label: 'Run Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const rows = await db
      .select({
        documentNumber: payrollRuns.documentNumber,
        period: sql<string>`to_char(${payrollRuns.periodStart}, 'Mon YYYY')`,
        payslipNumber: payslips.documentNumber,
        employeeCode: payslips.employeeCode,
        employeeName: payslips.employeeName,
        department: payslips.department,
        payableDays: payslips.payableDays,
        lopDays: payslips.lopDays,
        grossEarnings: payslips.grossEarnings,
        totalDeductions: payslips.totalDeductions,
        netPay: payslips.netPay,
        employerContributions: payslips.employerContributions,
        runStatus: payrollRuns.status,
      })
      .from(payslips)
      .innerJoin(payrollRuns, eq(payrollRuns.id, payslips.payrollRunId))
      .innerJoin(employees, eq(employees.id, payslips.employeeId))
      .where(and(...payrollRunConditions(tenantId, q), ...employeeConditions(tenantId, q)))
      .orderBy(desc(payrollRuns.year), desc(payrollRuns.month), asc(payslips.employeeCode));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['payableDays', 'lopDays', 'grossEarnings', 'totalDeductions', 'netPay', 'employerContributions']),
      total: rows.length,
    };
  },
};

const salaryComponentRegister: HrReportSpec = {
  id: 'salary-component-register',
  name: 'Component Register',
  group: 'PAYROLL',
  description: 'Every payslip line, so a figure can be traced to the rule that produced it.',
  permission: PERMISSIONS.PAYSLIP_VIEW,
  filters: ['payrollRunId', 'year', 'month', 'employeeId', 'departmentId', 'branchId', 'search'],
  columns: [
    { key: 'period', label: 'Period' },
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'componentCode', label: 'Code' },
    { key: 'componentName', label: 'Component' },
    { key: 'kind', label: 'Kind', type: 'badge' },
    { key: 'fullAmount', label: 'Full', type: 'money', total: true },
    { key: 'amount', label: 'Paid', type: 'money', total: true },
    { key: 'calculationNote', label: 'How it was worked out' },
  ],
  async run(tenantId, q) {
    const rows = await db
      .select({
        period: sql<string>`to_char(${payrollRuns.periodStart}, 'Mon YYYY')`,
        employeeCode: payslips.employeeCode,
        employeeName: payslips.employeeName,
        componentCode: payslipItems.componentCode,
        componentName: payslipItems.componentName,
        kind: payslipItems.kind,
        fullAmount: payslipItems.fullAmount,
        amount: payslipItems.amount,
        calculationNote: payslipItems.calculationNote,
      })
      .from(payslipItems)
      .innerJoin(payslips, eq(payslips.id, payslipItems.payslipId))
      .innerJoin(payrollRuns, eq(payrollRuns.id, payslips.payrollRunId))
      .innerJoin(employees, eq(employees.id, payslips.employeeId))
      .where(and(...payrollRunConditions(tenantId, q), ...employeeConditions(tenantId, q)))
      .orderBy(desc(payrollRuns.year), desc(payrollRuns.month), asc(payslips.employeeCode), asc(payslipItems.displayOrder));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['fullAmount', 'amount']), total: rows.length };
  },
};

const deductionsRegister: HrReportSpec = {
  id: 'deductions-register',
  name: 'Deductions Register',
  group: 'PAYROLL',
  description: 'Every deduction line across issued payslips — statutory and non-statutory alike — in one consolidated register.',
  note: 'Figures come from the payslips themselves, so a reprint of an old period shows what was actually deducted rather than what today’s rates would produce.',
  permission: PERMISSIONS.PAYSLIP_VIEW,
  filters: ['payrollRunId', 'year', 'month', 'employeeId', 'departmentId', 'branchId', 'search'],
  columns: [
    { key: 'period', label: 'Period' },
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'componentCode', label: 'Code' },
    { key: 'componentName', label: 'Deduction' },
    { key: 'amount', label: 'Amount', type: 'money', total: true },
    { key: 'calculationNote', label: 'How it was worked out' },
  ],
  async run(tenantId, q) {
    const rows = await db
      .select({
        period: sql<string>`to_char(${payrollRuns.periodStart}, 'Mon YYYY')`,
        employeeCode: payslips.employeeCode,
        employeeName: payslips.employeeName,
        componentCode: payslipItems.componentCode,
        componentName: payslipItems.componentName,
        amount: payslipItems.amount,
        calculationNote: payslipItems.calculationNote,
      })
      .from(payslipItems)
      .innerJoin(payslips, eq(payslips.id, payslipItems.payslipId))
      .innerJoin(payrollRuns, eq(payrollRuns.id, payslips.payrollRunId))
      .innerJoin(employees, eq(employees.id, payslips.employeeId))
      .where(and(sql`${payslipItems.kind} = 'DEDUCTION'`, ...payrollRunConditions(tenantId, q), ...employeeConditions(tenantId, q)))
      .orderBy(desc(payrollRuns.year), desc(payrollRuns.month), asc(payslips.employeeCode), asc(payslipItems.displayOrder));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['amount']), total: rows.length };
  },
};

/* ------------------------------------------------------------------ */
/* Statutory statements                                                */
/* ------------------------------------------------------------------ */

const statutoryFilters: ReportDefinition['filters'] = [
  'payrollRunId',
  'year',
  'month',
  'dateFrom',
  'dateTo',
  'employeeId',
  'departmentId',
  'branchId',
  'search',
];

const pfStatement: HrReportSpec = {
  id: 'pf-statement',
  name: 'PF Statement',
  group: 'PAYROLL',
  description: 'Provident fund deducted and contributed, per employee per period.',
  note: 'Read from the payslips, not recomputed. Employees the deduction never applied to are left out rather than filed as nil.',
  permission: PERMISSIONS.PAYSLIP_VIEW,
  filters: statutoryFilters,
  columns: [
    { key: 'documentNumber', label: 'Run' },
    { key: 'period', label: 'Period' },
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'uan', label: 'UAN' },
    { key: 'payableDays', label: 'Days', type: 'number', total: true },
    { key: 'wages', label: 'PF Wages', type: 'money', total: true },
    { key: 'employeeAmount', label: 'Employee', type: 'money', total: true },
    { key: 'employerAmount', label: 'Employer', type: 'money', total: true },
    { key: 'note', label: 'Basis' },
  ],
  run: (tenantId, q) => statutoryStatement(tenantId, q, { employee: 'PF-EE', employer: 'PF-ER' }, 'pfWages'),
};

const esiStatement: HrReportSpec = {
  id: 'esi-statement',
  name: 'ESI Statement',
  group: 'PAYROLL',
  description: 'ESI deducted and contributed, per employee per period.',
  note: 'Eligibility is decided at calculation time against the wage ceiling in force then, so somebody who crossed it mid-year appears only for the periods they were covered.',
  permission: PERMISSIONS.PAYSLIP_VIEW,
  filters: statutoryFilters,
  columns: [
    { key: 'documentNumber', label: 'Run' },
    { key: 'period', label: 'Period' },
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'payableDays', label: 'Days', type: 'number', total: true },
    { key: 'wages', label: 'ESI Wages', type: 'money', total: true },
    { key: 'employeeAmount', label: 'Employee', type: 'money', total: true },
    { key: 'employerAmount', label: 'Employer', type: 'money', total: true },
    { key: 'note', label: 'Basis' },
  ],
  run: (tenantId, q) => statutoryStatement(tenantId, q, { employee: 'ESI-EE', employer: 'ESI-ER' }, 'esiWages'),
};

const ptStatement: HrReportSpec = {
  id: 'pt-statement',
  name: 'Professional Tax Statement',
  group: 'PAYROLL',
  description: 'Professional tax deducted, per employee per period.',
  note: 'PT is slabbed by state and by month, and the slab that applied is recorded on the payslip line rather than looked up again here.',
  permission: PERMISSIONS.PAYSLIP_VIEW,
  filters: statutoryFilters,
  columns: [
    { key: 'documentNumber', label: 'Run' },
    { key: 'period', label: 'Period' },
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'wages', label: 'Gross', type: 'money', total: true },
    { key: 'employeeAmount', label: 'PT Deducted', type: 'money', total: true },
    { key: 'note', label: 'Slab' },
  ],
  run: (tenantId, q) => statutoryStatement(tenantId, q, { employee: 'PT' }, null),
};

const tdsStatement: HrReportSpec = {
  id: 'tds-statement',
  name: 'TDS Statement',
  group: 'PAYROLL',
  description: 'Income tax deducted at source, per employee per period.',
  note: 'A PAN is needed to file. Employees deducted without one show a blank PAN column, which is the point of showing it.',
  permission: PERMISSIONS.PAYSLIP_VIEW,
  filters: statutoryFilters,
  columns: [
    { key: 'documentNumber', label: 'Run' },
    { key: 'period', label: 'Period' },
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'pan', label: 'PAN' },
    { key: 'wages', label: 'Gross', type: 'money', total: true },
    { key: 'employeeAmount', label: 'TDS', type: 'money', total: true },
    { key: 'note', label: 'Basis' },
  ],
  run: (tenantId, q) => statutoryStatement(tenantId, q, { employee: 'TDS' }, null),
};

const lwfStatement: HrReportSpec = {
  id: 'lwf-statement',
  name: 'Labour Welfare Fund Statement',
  group: 'PAYROLL',
  description: 'Labour welfare fund deducted, per employee per period.',
  note: 'LWF is usually collected in only one or two months of the year, so most periods are legitimately empty.',
  permission: PERMISSIONS.PAYSLIP_VIEW,
  filters: statutoryFilters,
  columns: [
    { key: 'documentNumber', label: 'Run' },
    { key: 'period', label: 'Period' },
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'wages', label: 'Gross', type: 'money', total: true },
    { key: 'employeeAmount', label: 'LWF', type: 'money', total: true },
    { key: 'note', label: 'Basis' },
  ],
  run: (tenantId, q) => statutoryStatement(tenantId, q, { employee: 'LWF' }, null),
};

/* ------------------------------------------------------------------ */
/* HRMS registers                                                      */
/* ------------------------------------------------------------------ */

const employeeRegister: HrReportSpec = {
  id: 'employee-register',
  name: 'Employee Register',
  group: 'HRMS',
  description: 'The workforce as it stands, with role, department and dates.',
  permission: PERMISSIONS.EMPLOYEE_VIEW,
  filters: ['employeeId', 'departmentId', 'branchId', 'status', 'search'],
  columns: [
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'designation', label: 'Designation' },
    { key: 'department', label: 'Department' },
    { key: 'branch', label: 'Branch' },
    { key: 'joiningDate', label: 'Joined', type: 'date' },
    { key: 'confirmationDate', label: 'Confirmed', type: 'date' },
    { key: 'exitDate', label: 'Exited', type: 'date' },
    { key: 'employmentStatus', label: 'Status', type: 'status' },
    { key: 'mobile', label: 'Mobile' },
    { key: 'officialEmail', label: 'Work Email' },
  ],
  async run(tenantId, q) {
    const c = employeeConditions(tenantId, q);
    if (q.status) c.push(sql`${employmentStatuses.behaviour} = ${q.status}`);

    const rows = await db
      .select({
        employeeCode: employees.employeeCode,
        employeeName: sql<string>`trim(concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
        designation: designations.name,
        department: departments.name,
        branch: branches.name,
        joiningDate: employees.joiningDate,
        confirmationDate: employees.confirmationDate,
        exitDate: employees.exitDate,
        employmentStatus: employmentStatuses.name,
        mobile: employees.mobile,
        officialEmail: employees.officialEmail,
      })
      .from(employees)
      .leftJoin(designations, eq(designations.id, employees.designationId))
      .leftJoin(departments, eq(departments.id, employees.departmentId))
      .leftJoin(branches, eq(branches.id, employees.branchId))
      .leftJoin(employmentStatuses, eq(employmentStatuses.id, employees.employmentStatusId))
      .where(and(...c))
      .orderBy(asc(employees.employeeCode));

    return { rows: paged(rows, q), totals: {}, total: rows.length };
  },
};

const documentExpiryReport: HrReportSpec = {
  id: 'document-expiry',
  name: 'Document Expiry',
  group: 'HRMS',
  description: 'Employee documents due to expire within 30 days.',
  permission: PERMISSIONS.EMPLOYEE_VIEW,
  filters: ['employeeId', 'departmentId', 'branchId', 'search'],
  columns: [
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'fileName', label: 'Document' },
    { key: 'expiryDate', label: 'Expires', type: 'date' },
  ],
  async run(tenantId, q) {
    const today = new Date().toISOString().slice(0, 10);
    const rows = await db
      .select({
        employeeCode: employees.employeeCode,
        employeeName: sql<string>`trim(concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
        fileName: employeeDocuments.fileName,
        expiryDate: employeeDocuments.expiryDate,
      })
      .from(employeeDocuments)
      .innerJoin(employees, eq(employees.id, employeeDocuments.employeeId))
      .where(
        and(
          eq(employeeDocuments.tenantId, tenantId),
          isNull(employeeDocuments.deletedAt),
          sql`${employeeDocuments.expiryDate} is not null`,
          gte(employeeDocuments.expiryDate, today),
          lte(employeeDocuments.expiryDate, sql`current_date + interval '30 days'`),
          ...employeeConditions(tenantId, q),
        ),
      )
      .orderBy(asc(employeeDocuments.expiryDate));

    return { rows: paged(rows, q), totals: {}, total: rows.length };
  },
};

const probationDueReport: HrReportSpec = {
  id: 'probation-due',
  name: 'Probation Due',
  group: 'HRMS',
  description: 'Employees whose probation ends within 30 days.',
  note: 'Computed from joining date plus the probation period on the employee record, never stored, so it cannot drift from what the record actually says.',
  permission: PERMISSIONS.EMPLOYEE_VIEW,
  filters: ['employeeId', 'departmentId', 'branchId', 'search'],
  columns: [
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'department', label: 'Department' },
    { key: 'joiningDate', label: 'Joined', type: 'date' },
    { key: 'probationEnd', label: 'Probation Ends', type: 'date' },
  ],
  async run(tenantId, q) {
    const today = new Date().toISOString().slice(0, 10);
    const probationEnd = sql<string>`(${employees.joiningDate} + (coalesce(${employees.probationPeriodDays}, 0) || ' days')::interval)::date`;

    const rows = await db
      .select({
        employeeCode: employees.employeeCode,
        employeeName: sql<string>`trim(concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
        department: departments.name,
        joiningDate: employees.joiningDate,
        probationEnd,
      })
      .from(employees)
      .innerJoin(employmentStatuses, eq(employmentStatuses.id, employees.employmentStatusId))
      .leftJoin(departments, eq(departments.id, employees.departmentId))
      .where(
        and(
          ...employeeConditions(tenantId, q),
          eq(employmentStatuses.behaviour, 'PROBATION'),
          sql`${employees.probationPeriodDays} is not null`,
          gte(probationEnd, today),
          lte(probationEnd, sql`current_date + interval '30 days'`),
        ),
      )
      .orderBy(asc(probationEnd));

    return { rows: paged(rows, q), totals: {}, total: rows.length };
  },
};

const confirmationDueReport: HrReportSpec = {
  id: 'confirmation-due',
  name: 'Confirmation Due',
  group: 'HRMS',
  description: 'Probation already ended with no confirmation decision recorded.',
  permission: PERMISSIONS.EMPLOYEE_VIEW,
  filters: ['employeeId', 'departmentId', 'branchId', 'search'],
  columns: [
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'department', label: 'Department' },
    { key: 'joiningDate', label: 'Joined', type: 'date' },
    { key: 'probationEnd', label: 'Probation Ended', type: 'date' },
  ],
  async run(tenantId, q) {
    const today = new Date().toISOString().slice(0, 10);
    const probationEnd = sql<string>`(${employees.joiningDate} + (coalesce(${employees.probationPeriodDays}, 0) || ' days')::interval)::date`;

    const rows = await db
      .select({
        employeeCode: employees.employeeCode,
        employeeName: sql<string>`trim(concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
        department: departments.name,
        joiningDate: employees.joiningDate,
        probationEnd,
      })
      .from(employees)
      .innerJoin(employmentStatuses, eq(employmentStatuses.id, employees.employmentStatusId))
      .leftJoin(departments, eq(departments.id, employees.departmentId))
      .where(
        and(
          ...employeeConditions(tenantId, q),
          eq(employmentStatuses.behaviour, 'PROBATION'),
          sql`${employees.confirmationDate} is null`,
          sql`${employees.probationPeriodDays} is not null`,
          lte(probationEnd, today),
        ),
      )
      .orderBy(asc(probationEnd));

    return { rows: paged(rows, q), totals: {}, total: rows.length };
  },
};

const attendanceRegister: HrReportSpec = {
  id: 'attendance-register',
  name: 'Attendance Register',
  group: 'HRMS',
  description: 'Day by day, with the shift as it stood on the day.',
  note: 'The shift timings are snapshotted onto each day, so changing a shift master does not restate what somebody was asked to work.',
  permission: PERMISSIONS.ATTENDANCE_VIEW,
  filters: ['dateFrom', 'dateTo', 'employeeId', 'departmentId', 'branchId', 'status', 'search'],
  columns: [
    { key: 'attendanceDate', label: 'Date', type: 'date' },
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'department', label: 'Department' },
    { key: 'status', label: 'Status', type: 'status' },
    { key: 'shiftCode', label: 'Shift' },
    { key: 'shiftStartTime', label: 'From' },
    { key: 'shiftEndTime', label: 'To' },
    { key: 'workedMinutes', label: 'Worked (min)', type: 'number', total: true },
    { key: 'lateMinutes', label: 'Late (min)', type: 'number', total: true },
    { key: 'overtimeMinutes', label: 'OT (min)', type: 'number', total: true },
    { key: 'payableDays', label: 'Payable', type: 'number', total: true },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(attendance.tenantId, tenantId), ...employeeConditions(tenantId, q)];
    if (q.dateFrom) c.push(gte(attendance.attendanceDate, q.dateFrom));
    if (q.dateTo) c.push(lte(attendance.attendanceDate, q.dateTo));
    if (q.status) c.push(sql`${attendance.status} = ${q.status}`);

    const rows = await db
      .select({
        attendanceDate: attendance.attendanceDate,
        employeeCode: employees.employeeCode,
        employeeName: sql<string>`trim(concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
        department: departments.name,
        status: attendance.status,
        shiftCode: attendance.shiftCode,
        shiftStartTime: attendance.shiftStartTime,
        shiftEndTime: attendance.shiftEndTime,
        workedMinutes: attendance.workedMinutes,
        lateMinutes: attendance.lateMinutes,
        overtimeMinutes: attendance.overtimeMinutes,
        payableDays: attendance.payableDays,
      })
      .from(attendance)
      .innerJoin(employees, eq(employees.id, attendance.employeeId))
      .leftJoin(departments, eq(departments.id, employees.departmentId))
      .where(and(...c))
      .orderBy(desc(attendance.attendanceDate), asc(employees.employeeCode));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['workedMinutes', 'lateMinutes', 'overtimeMinutes', 'payableDays']),
      total: rows.length,
    };
  },
};

const overtimeRegister: HrReportSpec = {
  id: 'overtime-register',
  name: 'Overtime Register',
  group: 'HRMS',
  description: 'Every overtime claim, what was recorded, what was claimed and what was approved.',
  note: 'The rate shown is what was fixed onto the claim when it was decided — the payroll amount it produced appears on the Salary Register once the period is processed.',
  permission: PERMISSIONS.OVERTIME_VIEW,
  filters: ['dateFrom', 'dateTo', 'employeeId', 'departmentId', 'branchId', 'status', 'search'],
  columns: [
    { key: 'overtimeDate', label: 'Date', type: 'date' },
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'department', label: 'Department' },
    { key: 'overtimeTypeName', label: 'OT Type' },
    { key: 'recordedMinutes', label: 'Recorded (min)', type: 'number', total: true },
    { key: 'claimedMinutes', label: 'Claimed (min)', type: 'number', total: true },
    { key: 'approvedMinutes', label: 'Approved (min)', type: 'number', total: true },
    { key: 'rateBasis', label: 'Rate Basis' },
    { key: 'status', label: 'Status', type: 'status' },
    { key: 'decisionRemarks', label: 'Decision Remarks' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(overtimeClaims.tenantId, tenantId), isNull(overtimeClaims.deletedAt), ...employeeConditions(tenantId, q)];
    if (q.dateFrom) c.push(gte(overtimeClaims.overtimeDate, q.dateFrom));
    if (q.dateTo) c.push(lte(overtimeClaims.overtimeDate, q.dateTo));
    if (q.status) c.push(sql`${overtimeClaims.status} = ${q.status}`);

    const rows = await db
      .select({
        overtimeDate: overtimeClaims.overtimeDate,
        employeeCode: employees.employeeCode,
        employeeName: sql<string>`trim(concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
        department: departments.name,
        overtimeTypeName: overtimeTypes.name,
        recordedMinutes: overtimeClaims.recordedMinutes,
        claimedMinutes: overtimeClaims.claimedMinutes,
        approvedMinutes: overtimeClaims.approvedMinutes,
        rateBasis: overtimeClaims.rateBasis,
        status: overtimeClaims.status,
        decisionRemarks: overtimeClaims.decisionRemarks,
      })
      .from(overtimeClaims)
      .innerJoin(employees, eq(employees.id, overtimeClaims.employeeId))
      .leftJoin(departments, eq(departments.id, employees.departmentId))
      .leftJoin(overtimeTypes, eq(overtimeTypes.id, overtimeClaims.overtimeTypeId))
      .where(and(...c))
      .orderBy(desc(overtimeClaims.overtimeDate), asc(employees.employeeCode));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['recordedMinutes', 'claimedMinutes', 'approvedMinutes']),
      total: rows.length,
    };
  },
};

const leaveRegister: HrReportSpec = {
  id: 'leave-register',
  name: 'Leave Register',
  group: 'HRMS',
  description: 'Every leave request and what happened to it.',
  permission: PERMISSIONS.LEAVE_VIEW,
  filters: ['dateFrom', 'dateTo', 'employeeId', 'departmentId', 'branchId', 'leaveTypeId', 'status', 'search'],
  columns: [
    { key: 'documentNumber', label: 'Request No' },
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'department', label: 'Department' },
    { key: 'leaveTypeName', label: 'Leave Type' },
    { key: 'fromDate', label: 'From', type: 'date' },
    { key: 'toDate', label: 'To', type: 'date' },
    { key: 'totalDays', label: 'Days', type: 'number', total: true },
    { key: 'status', label: 'Status', type: 'status' },
    { key: 'reason', label: 'Reason' },
    { key: 'decisionRemarks', label: 'Decision Remarks' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(leaveRequests.tenantId, tenantId), isNull(leaveRequests.deletedAt), ...employeeConditions(tenantId, q)];
    if (q.dateFrom) c.push(gte(leaveRequests.toDate, q.dateFrom));
    if (q.dateTo) c.push(lte(leaveRequests.fromDate, q.dateTo));
    if (q.leaveTypeId) c.push(eq(leaveRequests.leaveTypeId, q.leaveTypeId));
    if (q.status) c.push(sql`${leaveRequests.status} = ${q.status}`);

    const rows = await db
      .select({
        documentNumber: leaveRequests.documentNumber,
        employeeCode: employees.employeeCode,
        employeeName: sql<string>`trim(concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
        department: departments.name,
        leaveTypeName: leaveTypes.name,
        fromDate: leaveRequests.fromDate,
        toDate: leaveRequests.toDate,
        totalDays: leaveRequests.totalDays,
        status: leaveRequests.status,
        reason: leaveRequests.reason,
        decisionRemarks: leaveRequests.decisionRemarks,
      })
      .from(leaveRequests)
      .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .leftJoin(departments, eq(departments.id, employees.departmentId))
      .where(and(...c))
      .orderBy(desc(leaveRequests.fromDate), asc(employees.employeeCode));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['totalDays']), total: rows.length };
  },
};

const leaveBalanceRegister: HrReportSpec = {
  id: 'leave-balance-register',
  name: 'Leave Balance Register',
  group: 'HRMS',
  description: 'Entitlement, taken and remaining, by employee and leave type.',
  note: 'The available figure is recomputed from the ledger rows rather than read from a stored total, so it cannot drift from the trail behind it.',
  permission: PERMISSIONS.LEAVE_VIEW,
  filters: ['year', 'employeeId', 'departmentId', 'branchId', 'leaveTypeId', 'search'],
  columns: [
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'department', label: 'Department' },
    { key: 'leaveTypeName', label: 'Leave Type' },
    { key: 'year', label: 'Year', type: 'number' },
    { key: 'openingBalance', label: 'Opening', type: 'number', total: true },
    { key: 'accrued', label: 'Accrued', type: 'number', total: true },
    { key: 'adjusted', label: 'Adjusted', type: 'number', total: true },
    { key: 'taken', label: 'Taken', type: 'number', total: true },
    { key: 'encashed', label: 'Encashed', type: 'number', total: true },
    { key: 'reserved', label: 'Held', type: 'number', total: true },
    { key: 'available', label: 'Available', type: 'number', total: true },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(leaveBalances.tenantId, tenantId), ...employeeConditions(tenantId, q)];
    if (q.year) c.push(eq(leaveBalances.year, q.year));
    if (q.leaveTypeId) c.push(eq(leaveBalances.leaveTypeId, q.leaveTypeId));

    const rows = await db
      .select({
        employeeCode: employees.employeeCode,
        employeeName: sql<string>`trim(concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
        department: departments.name,
        leaveTypeName: leaveTypes.name,
        year: leaveBalances.year,
        openingBalance: leaveBalances.openingBalance,
        accrued: leaveBalances.accrued,
        adjusted: leaveBalances.adjusted,
        taken: leaveBalances.taken,
        encashed: leaveBalances.encashed,
        reserved: leaveBalances.reserved,
      })
      .from(leaveBalances)
      .innerJoin(employees, eq(employees.id, leaveBalances.employeeId))
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveBalances.leaveTypeId))
      .leftJoin(departments, eq(departments.id, employees.departmentId))
      .where(and(...c))
      .orderBy(asc(employees.employeeCode), asc(leaveTypes.name));

    const withAvailable = rows.map((r) => ({
      ...r,
      available:
        Math.round(
          (num(r.openingBalance) + num(r.accrued) + num(r.adjusted) - num(r.taken) - num(r.encashed) - num(r.reserved)) * 100,
        ) / 100,
    }));

    return {
      rows: paged(withAvailable, q),
      totals: sumColumns(withAvailable, ['openingBalance', 'accrued', 'adjusted', 'taken', 'encashed', 'reserved', 'available']),
      total: withAvailable.length,
    };
  },
};

const loanRegister: HrReportSpec = {
  id: 'loan-register',
  name: 'Loan & Advance Register',
  group: 'PAYROLL',
  description: 'What the company has lent, what has come back and what is still out.',
  note: 'The outstanding balance is rebuilt from the repayment rows rather than nudged, so it always agrees with the trail behind it.',
  permission: PERMISSIONS.LOAN_VIEW,
  filters: ['dateFrom', 'dateTo', 'employeeId', 'departmentId', 'branchId', 'status', 'search'],
  columns: [
    { key: 'documentNumber', label: 'Loan No' },
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'kind', label: 'Kind', type: 'badge' },
    { key: 'requestDate', label: 'Raised', type: 'date' },
    { key: 'disbursedDate', label: 'Disbursed', type: 'date' },
    { key: 'principalAmount', label: 'Principal', type: 'money', total: true },
    { key: 'totalInterest', label: 'Interest', type: 'money', total: true },
    { key: 'emiAmount', label: 'Instalment', type: 'money' },
    { key: 'totalRepaid', label: 'Repaid', type: 'money', total: true },
    { key: 'outstandingPrincipal', label: 'Outstanding', type: 'money', total: true },
    { key: 'status', label: 'Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(employeeLoans.tenantId, tenantId), isNull(employeeLoans.deletedAt), ...employeeConditions(tenantId, q)];
    if (q.dateFrom) c.push(gte(employeeLoans.requestDate, q.dateFrom));
    if (q.dateTo) c.push(lte(employeeLoans.requestDate, q.dateTo));
    if (q.status) c.push(sql`${employeeLoans.status} = ${q.status}`);

    const rows = await db
      .select({
        documentNumber: employeeLoans.documentNumber,
        employeeCode: employees.employeeCode,
        employeeName: sql<string>`trim(concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
        kind: employeeLoans.kind,
        requestDate: employeeLoans.requestDate,
        disbursedDate: employeeLoans.disbursedDate,
        principalAmount: employeeLoans.principalAmount,
        totalInterest: employeeLoans.totalInterest,
        emiAmount: employeeLoans.emiAmount,
        totalRepaid: employeeLoans.totalRepaid,
        outstandingPrincipal: employeeLoans.outstandingPrincipal,
        status: employeeLoans.status,
      })
      .from(employeeLoans)
      .innerJoin(employees, eq(employees.id, employeeLoans.employeeId))
      .where(and(...c))
      .orderBy(desc(employeeLoans.requestDate));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['principalAmount', 'totalInterest', 'totalRepaid', 'outstandingPrincipal']),
      total: rows.length,
    };
  },
};

const reimbursementRegister: HrReportSpec = {
  id: 'reimbursement-register',
  name: 'Reimbursement Register',
  group: 'PAYROLL',
  description: 'Expense claims raised, what was allowed and whether it has been paid.',
  permission: PERMISSIONS.REIMBURSEMENT_VIEW,
  filters: ['dateFrom', 'dateTo', 'employeeId', 'departmentId', 'branchId', 'status', 'search'],
  columns: [
    { key: 'documentNumber', label: 'Claim No' },
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'category', label: 'Category' },
    { key: 'expenseDate', label: 'Spent On', type: 'date' },
    { key: 'claimedAmount', label: 'Claimed', type: 'money', total: true },
    { key: 'approvedAmount', label: 'Allowed', type: 'money', total: true },
    { key: 'isTaxable', label: 'Taxable', type: 'badge' },
    { key: 'status', label: 'Status', type: 'status' },
    { key: 'description', label: 'What it was for' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [
      eq(reimbursementClaims.tenantId, tenantId),
      isNull(reimbursementClaims.deletedAt),
      ...employeeConditions(tenantId, q),
    ];
    if (q.dateFrom) c.push(gte(reimbursementClaims.expenseDate, q.dateFrom));
    if (q.dateTo) c.push(lte(reimbursementClaims.expenseDate, q.dateTo));
    if (q.status) c.push(sql`${reimbursementClaims.status} = ${q.status}`);

    const rows = await db
      .select({
        documentNumber: reimbursementClaims.documentNumber,
        employeeCode: employees.employeeCode,
        employeeName: sql<string>`trim(concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
        category: reimbursementClaims.category,
        expenseDate: reimbursementClaims.expenseDate,
        claimedAmount: reimbursementClaims.claimedAmount,
        approvedAmount: reimbursementClaims.approvedAmount,
        isTaxable: sql<string>`case when ${reimbursementClaims.isTaxable} then 'Taxable' else 'Not taxable' end`,
        status: reimbursementClaims.status,
        description: reimbursementClaims.description,
      })
      .from(reimbursementClaims)
      .innerJoin(employees, eq(employees.id, reimbursementClaims.employeeId))
      .where(and(...c))
      .orderBy(desc(reimbursementClaims.expenseDate));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['claimedAmount', 'approvedAmount']), total: rows.length };
  },
};

const exitRegister: HrReportSpec = {
  id: 'exit-register',
  name: 'Exit & Settlement Register',
  group: 'HRMS',
  description: 'Who is leaving, what notice was served and what the settlement came to.',
  note: 'A negative net payable means the employee owed the company more than was due to them.',
  permission: PERMISSIONS.EXIT_MANAGE,
  filters: ['dateFrom', 'dateTo', 'employeeId', 'departmentId', 'branchId', 'status', 'search'],
  columns: [
    { key: 'employeeCode', label: 'Emp Code' },
    { key: 'employeeName', label: 'Employee' },
    { key: 'department', label: 'Department' },
    { key: 'exitType', label: 'Type' },
    { key: 'exitReason', label: 'Reason' },
    { key: 'noticeDate', label: 'Notice Given', type: 'date' },
    { key: 'lastWorkingDate', label: 'Last Day', type: 'date' },
    { key: 'noticeDaysRequired', label: 'Notice Due', type: 'number' },
    { key: 'noticeDaysServed', label: 'Notice Served', type: 'number' },
    { key: 'status', label: 'Status', type: 'status' },
    { key: 'settlementNumber', label: 'F&F No' },
    { key: 'netPayable', label: 'Net Payable', type: 'money', total: true },
    { key: 'settlementStatus', label: 'F&F Status', type: 'status' },
  ],
  async run(tenantId, q) {
    const c: SQL[] = [eq(employeeExits.tenantId, tenantId), isNull(employeeExits.deletedAt), ...employeeConditions(tenantId, q)];
    if (q.dateFrom) c.push(gte(employeeExits.lastWorkingDate, q.dateFrom));
    if (q.dateTo) c.push(lte(employeeExits.lastWorkingDate, q.dateTo));
    if (q.status) c.push(sql`${employeeExits.status} = ${q.status}`);

    const rows = await db
      .select({
        employeeCode: employees.employeeCode,
        employeeName: sql<string>`trim(concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
        department: departments.name,
        exitType: exitTypes.name,
        exitReason: exitReasons.name,
        noticeDate: employeeExits.noticeDate,
        lastWorkingDate: employeeExits.lastWorkingDate,
        noticeDaysRequired: employeeExits.noticeDaysRequired,
        noticeDaysServed: employeeExits.noticeDaysServed,
        status: employeeExits.status,
        settlementNumber: fullAndFinalSettlements.documentNumber,
        netPayable: fullAndFinalSettlements.netPayable,
        settlementStatus: fullAndFinalSettlements.status,
      })
      .from(employeeExits)
      .innerJoin(employees, eq(employees.id, employeeExits.employeeId))
      .leftJoin(departments, eq(departments.id, employees.departmentId))
      .leftJoin(exitTypes, eq(exitTypes.id, employeeExits.exitTypeId))
      .leftJoin(exitReasons, eq(exitReasons.id, employeeExits.exitReasonId))
      .leftJoin(
        fullAndFinalSettlements,
        and(
          eq(fullAndFinalSettlements.exitId, employeeExits.id),
          sql`${fullAndFinalSettlements.status} <> 'CANCELLED'`,
          isNull(fullAndFinalSettlements.deletedAt),
        ),
      )
      .where(and(...c))
      .orderBy(desc(employeeExits.lastWorkingDate));

    return { rows: paged(rows, q), totals: sumColumns(rows, ['netPayable']), total: rows.length };
  },
};

/** Report groups that also require HR_REPORT_VIEW, checked by the report routes. */
export const HR_REPORT_GROUPS: readonly string[] = ['HRMS', 'PAYROLL'];

export const HR_REPORT_SPECS: HrReportSpec[] = [
  // Payroll
  salaryRegister,
  salaryComponentRegister,
  deductionsRegister,
  pfStatement,
  esiStatement,
  ptStatement,
  tdsStatement,
  lwfStatement,
  loanRegister,
  reimbursementRegister,
  // HRMS
  employeeRegister,
  documentExpiryReport,
  probationDueReport,
  confirmationDueReport,
  attendanceRegister,
  overtimeRegister,
  leaveRegister,
  leaveBalanceRegister,
  exitRegister,
];
