import { and, count, desc, eq, gt, gte, isNull, lte, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  attendance,
  branches,
  db,
  departments,
  employeeDocuments,
  employeeExits,
  employees,
  employmentStatuses,
  employmentTypes,
  leaveRequests,
  leaveTypes,
  onDutyRequests,
  overtimeClaims,
  payrollRuns,
  payslipItems,
  payslips,
  permissionRequests,
} from '../db';
import { missingRates } from './statutory.service';

/**
 * HR Dashboard aggregates (spec §38–39).
 *
 * Every figure is a real query. A section whose module has recorded nothing yet
 * reports itself unavailable rather than returning a zero, because a confident
 * "0 absent today" is indistinguishable from "we are not tracking that" and §77
 * forbids mock data on production screens. Availability is now measured — asked
 * of the tables themselves — rather than declared in code.
 */

export interface HrDashboardRange {
  dateFrom?: string;
  dateTo?: string;
  departmentId?: string;
  branchId?: string;
  designationId?: string;
  employeeTypeId?: string;
}

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));

function employeeConditions(tenantId: string, range: HrDashboardRange) {
  const conditions = [eq(employees.tenantId, tenantId), isNull(employees.deletedAt)];
  if (range.departmentId) conditions.push(eq(employees.departmentId, range.departmentId));
  if (range.branchId) conditions.push(eq(employees.branchId, range.branchId));
  if (range.designationId) conditions.push(eq(employees.designationId, range.designationId));
  if (range.employeeTypeId) conditions.push(eq(employees.employeeTypeId, range.employeeTypeId));
  return conditions;
}

/** Headcount by the status master's *behaviour*, never its label — labels are tenant-renameable. */
async function getHeadcount(tenantId: string, range: HrDashboardRange) {
  const base = employeeConditions(tenantId, range);

  const rows = await db
    .select({
      behaviour: employmentStatuses.behaviour,
      total: count(),
    })
    .from(employees)
    .leftJoin(employmentStatuses, eq(employmentStatuses.id, employees.employmentStatusId))
    .where(and(...base))
    .groupBy(employmentStatuses.behaviour);

  const byBehaviour = Object.fromEntries(rows.map((r) => [r.behaviour ?? 'UNSET', num(r.total)]));
  const total = rows.reduce((sum, r) => sum + num(r.total), 0);

  return {
    total,
    active: byBehaviour['ACTIVE'] ?? 0,
    probation: byBehaviour['PROBATION'] ?? 0,
    notice: byBehaviour['NOTICE'] ?? 0,
    exited: byBehaviour['EXITED'] ?? 0,
    inactive: byBehaviour['INACTIVE'] ?? 0,
    /** Employees with no status assigned — a data-quality signal worth surfacing, not hiding. */
    unassigned: byBehaviour['UNSET'] ?? 0,
  };
}

/** Joiners and exits inside the range, so "new this month" is a real count. */
async function getMovement(tenantId: string, range: HrDashboardRange) {
  const base = employeeConditions(tenantId, range);
  const from = range.dateFrom;
  const to = range.dateTo;

  const joinConditions = [...base];
  if (from) joinConditions.push(gte(employees.joiningDate, from));
  if (to) joinConditions.push(lte(employees.joiningDate, to));

  const exitConditions = [...base, sql`${employees.exitDate} is not null`];
  if (from) exitConditions.push(gte(employees.exitDate, from));
  if (to) exitConditions.push(lte(employees.exitDate, to));

  const [joiners, exits] = await Promise.all([
    db.select({ total: count() }).from(employees).where(and(...joinConditions)),
    db.select({ total: count() }).from(employees).where(and(...exitConditions)),
  ]);

  const joined = num(joiners[0]?.total);
  const left = num(exits[0]?.total);
  return { joiners: joined, exits: left, netGrowth: joined - left };
}

/** Headcount per department, largest first (§39). */
async function getByDepartment(tenantId: string, range: HrDashboardRange) {
  const rows = await db
    .select({
      departmentId: employees.departmentId,
      departmentName: sql<string>`coalesce(${departments.name}, 'Unassigned')`,
      total: count(),
    })
    .from(employees)
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .where(and(...employeeConditions(tenantId, range)))
    .groupBy(employees.departmentId, departments.name)
    .orderBy(desc(count()))
    .limit(12);

  const total = rows.reduce((sum, r) => sum + num(r.total), 0);
  return rows.map((r) => ({
    departmentId: r.departmentId,
    departmentName: r.departmentName,
    employees: num(r.total),
    percent: total > 0 ? Math.round((num(r.total) / total) * 1000) / 10 : 0,
  }));
}

/** Headcount per branch, largest first — same shape as `getByDepartment`, grouped the other way. */
async function getByBranch(tenantId: string, range: HrDashboardRange) {
  const rows = await db
    .select({
      branchId: employees.branchId,
      branchName: sql<string>`coalesce(${branches.name}, 'Unassigned')`,
      total: count(),
    })
    .from(employees)
    .leftJoin(branches, eq(branches.id, employees.branchId))
    .where(and(...employeeConditions(tenantId, range)))
    .groupBy(employees.branchId, branches.name)
    .orderBy(desc(count()))
    .limit(12);

  const total = rows.reduce((sum, r) => sum + num(r.total), 0);
  return rows.map((r) => ({
    branchId: r.branchId,
    branchName: r.branchName,
    employees: num(r.total),
    percent: total > 0 ? Math.round((num(r.total) / total) * 1000) / 10 : 0,
  }));
}

/**
 * Monthly joiners and exits, merged into one series — the spec's "Employee
 * Headcount Trend" and "New Joiners vs Exits" are the same underlying numbers
 * read two ways, so one query serves both charts.
 */
async function getWorkforceTrend(tenantId: string, range: HrDashboardRange) {
  const base = employeeConditions(tenantId, range);
  const [joinRows, exitRows] = await Promise.all([
    db
      .select({ month: sql<string>`to_char(${employees.joiningDate}, 'YYYY-MM')`, total: count() })
      .from(employees)
      .where(and(...base))
      .groupBy(sql`to_char(${employees.joiningDate}, 'YYYY-MM')`),
    db
      .select({ month: sql<string>`to_char(${employees.exitDate}, 'YYYY-MM')`, total: count() })
      .from(employees)
      .where(and(...base, sql`${employees.exitDate} is not null`))
      .groupBy(sql`to_char(${employees.exitDate}, 'YYYY-MM')`),
  ]);

  const joinersByMonth = new Map(joinRows.map((r) => [r.month, num(r.total)]));
  const exitsByMonth = new Map(exitRows.map((r) => [r.month, num(r.total)]));
  const months = [...new Set([...joinersByMonth.keys(), ...exitsByMonth.keys()])].sort();

  return months.map((month) => ({
    month,
    joiners: joinersByMonth.get(month) ?? 0,
    exits: exitsByMonth.get(month) ?? 0,
  }));
}

/** Headcount by gender (§39's "Gender Distribution"). */
async function getByGender(tenantId: string, range: HrDashboardRange) {
  const rows = await db
    .select({ gender: employees.gender, total: count() })
    .from(employees)
    .where(and(...employeeConditions(tenantId, range)))
    .groupBy(employees.gender);

  const total = rows.reduce((sum, r) => sum + num(r.total), 0);
  return rows.map((r) => ({
    gender: r.gender ?? 'NOT_SPECIFIED',
    total: num(r.total),
    percent: total > 0 ? Math.round((num(r.total) / total) * 1000) / 10 : 0,
  }));
}

/** Headcount by employment type (§39's "Employment Type Distribution"). */
async function getByEmploymentType(tenantId: string, range: HrDashboardRange) {
  const rows = await db
    .select({ employmentTypeId: employees.employmentTypeId, employmentTypeName: sql<string>`coalesce(${employmentTypes.name}, 'Unassigned')`, total: count() })
    .from(employees)
    .leftJoin(employmentTypes, eq(employmentTypes.id, employees.employmentTypeId))
    .where(and(...employeeConditions(tenantId, range)))
    .groupBy(employees.employmentTypeId, employmentTypes.name)
    .orderBy(desc(count()));

  const total = rows.reduce((sum, r) => sum + num(r.total), 0);
  return rows.map((r) => ({
    employmentTypeId: r.employmentTypeId,
    employmentTypeName: r.employmentTypeName,
    total: num(r.total),
    percent: total > 0 ? Math.round((num(r.total) / total) * 1000) / 10 : 0,
  }));
}

/**
 * Upcoming birthdays and work anniversaries (§43).
 *
 * Compared on month/day only, so the year of joining or birth is irrelevant —
 * and it wraps across the year end.
 */
async function getCelebrations(tenantId: string) {
  const base = [eq(employees.tenantId, tenantId), isNull(employees.deletedAt)];
  // Typed loosely on purpose: joiningDate is NOT NULL and dateOfBirth is
  // nullable, so they are different column types to Drizzle even though the
  // month/day comparison is identical for both.
  const within = (col: AnyPgColumn) =>
    sql`(to_char(${col}, 'MM-DD') >= to_char(current_date, 'MM-DD')
         and to_char(${col}, 'MM-DD') <= to_char(current_date + interval '30 days', 'MM-DD'))
        or (to_char(current_date + interval '30 days', 'MM-DD') < to_char(current_date, 'MM-DD')
            and (to_char(${col}, 'MM-DD') >= to_char(current_date, 'MM-DD')
                 or to_char(${col}, 'MM-DD') <= to_char(current_date + interval '30 days', 'MM-DD')))`;

  const [birthdays, anniversaries] = await Promise.all([
    db
      .select({
        id: employees.id,
        name: sql<string>`coalesce(${employees.displayName}, concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
        date: employees.dateOfBirth,
      })
      .from(employees)
      .where(and(...base, sql`${employees.dateOfBirth} is not null`, within(employees.dateOfBirth)))
      .limit(10),
    db
      .select({
        id: employees.id,
        name: sql<string>`coalesce(${employees.displayName}, concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
        date: employees.joiningDate,
        years: sql<number>`extract(year from age(current_date, ${employees.joiningDate}))::int`,
      })
      .from(employees)
      .where(and(...base, within(employees.joiningDate)))
      .limit(10),
  ]);

  // A first-day employee is not celebrating a work anniversary.
  return { birthdays, anniversaries: anniversaries.filter((a) => num(a.years) >= 1) };
}

/** Documents due to expire within 30 days — same window `employee-document.service.ts`'s `documentStatus()` uses for "expiring soon". */
async function getDocumentsExpiring(tenantId: string, range: HrDashboardRange) {
  const today = new Date().toISOString().slice(0, 10);
  const rows = await db
    .select({
      id: employeeDocuments.id,
      employeeId: employeeDocuments.employeeId,
      employeeCode: employees.employeeCode,
      name: sql<string>`coalesce(${employees.displayName}, concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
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
        ...employeeConditions(tenantId, range),
      ),
    )
    .orderBy(employeeDocuments.expiryDate)
    .limit(20);
  return rows;
}

/** Employees whose probation ends within 30 days — computed from `joiningDate + probationPeriodDays`, never stored, so it never drifts from what the employee record actually says. */
async function getProbationDue(tenantId: string, range: HrDashboardRange) {
  const today = new Date().toISOString().slice(0, 10);
  const probationEnd = sql<string>`(${employees.joiningDate} + (coalesce(${employees.probationPeriodDays}, 0) || ' days')::interval)::date`;

  const rows = await db
    .select({
      id: employees.id,
      employeeCode: employees.employeeCode,
      name: sql<string>`coalesce(${employees.displayName}, concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
      probationEnd,
    })
    .from(employees)
    .innerJoin(employmentStatuses, eq(employmentStatuses.id, employees.employmentStatusId))
    .where(
      and(
        ...employeeConditions(tenantId, range),
        eq(employmentStatuses.behaviour, 'PROBATION'),
        sql`${employees.probationPeriodDays} is not null`,
        gte(probationEnd, today),
        lte(probationEnd, sql`current_date + interval '30 days'`),
      ),
    )
    .orderBy(probationEnd)
    .limit(20);
  return rows;
}

/** Employees whose probation has already ended but no confirmation date was ever recorded — overdue for a decision, not just "coming up" like `getProbationDue`. */
async function getConfirmationDue(tenantId: string, range: HrDashboardRange) {
  const today = new Date().toISOString().slice(0, 10);
  const probationEnd = sql<string>`(${employees.joiningDate} + (coalesce(${employees.probationPeriodDays}, 0) || ' days')::interval)::date`;

  const rows = await db
    .select({
      id: employees.id,
      employeeCode: employees.employeeCode,
      name: sql<string>`coalesce(${employees.displayName}, concat(${employees.firstName}, ' ', coalesce(${employees.lastName}, '')))`,
      probationEnd,
    })
    .from(employees)
    .innerJoin(employmentStatuses, eq(employmentStatuses.id, employees.employmentStatusId))
    .where(
      and(
        ...employeeConditions(tenantId, range),
        eq(employmentStatuses.behaviour, 'PROBATION'),
        sql`${employees.confirmationDate} is null`,
        sql`${employees.probationPeriodDays} is not null`,
        lte(probationEnd, today),
      ),
    )
    .orderBy(probationEnd)
    .limit(20);
  return rows;
}

/** Statutory deductions switched on with no rate covering today — reuses the exact check the payroll run itself refuses to calculate against, surfaced here before it blocks anyone. */
async function getComplianceAlerts(tenantId: string) {
  const today = new Date().toISOString().slice(0, 10);
  const missing = await missingRates(tenantId, today);
  return missing.map((type) => ({ statutoryType: type, message: `${type} is switched on with no rate in force today.` }));
}

/* ------------------------------------------------------------------ */
/* Attendance, leave, requests and payroll                             */
/* ------------------------------------------------------------------ */

/**
 * Today, as the roster and the register see it.
 *
 * Read from `hr_attendance` rather than counted against a headcount, because
 * the roster is the only thing that knows who was *expected* today — weekly
 * offs and holidays are rows there, not absences.
 */
async function getToday(tenantId: string, range: HrDashboardRange) {
  const today = new Date().toISOString().slice(0, 10);

  const [rows, lateRows] = await Promise.all([
    db
      .select({ status: attendance.status, total: count() })
      .from(attendance)
      .innerJoin(employees, eq(employees.id, attendance.employeeId))
      .where(and(eq(attendance.tenantId, tenantId), eq(attendance.attendanceDate, today), ...employeeConditions(tenantId, range)))
      .groupBy(attendance.status),
    // Late is a fact about a present day (minutes past shift start), not a status of its own — counted separately from the status breakdown above.
    db
      .select({ total: count() })
      .from(attendance)
      .innerJoin(employees, eq(employees.id, attendance.employeeId))
      .where(
        and(
          eq(attendance.tenantId, tenantId),
          eq(attendance.attendanceDate, today),
          gt(attendance.lateMinutes, 0),
          ...employeeConditions(tenantId, range),
        ),
      ),
  ]);

  const by = Object.fromEntries(rows.map((r) => [r.status, num(r.total)]));
  const rostered = rows.reduce((sum, r) => sum + num(r.total), 0);
  const expected = rostered - (by['WEEKLY_OFF'] ?? 0) - (by['HOLIDAY'] ?? 0);
  const present = (by['PRESENT'] ?? 0) + (by['HALF_DAY'] ?? 0) + (by['ON_OD'] ?? 0);

  return {
    date: today,
    rostered,
    /** Everyone the roster expected in — weekly offs and holidays excluded. */
    expected,
    present,
    absent: by['ABSENT'] ?? 0,
    onLeave: by['ON_LEAVE'] ?? 0,
    onDuty: by['ON_OD'] ?? 0,
    halfDay: by['HALF_DAY'] ?? 0,
    weeklyOff: by['WEEKLY_OFF'] ?? 0,
    holiday: by['HOLIDAY'] ?? 0,
    /** Rostered but not yet marked — a prompt to finish marking, not a measure of absence. */
    notMarked: by['NOT_MARKED'] ?? 0,
    lateToday: num(lateRows[0]?.total),
    /** Today's loss-of-pay days — an unmarked-absent day, the same status payroll's LOP calculation reads. */
    lopToday: by['ABSENT'] ?? 0,
    attendancePercent: expected > 0 ? Math.round((present / expected) * 1000) / 10 : 0,
  };
}

/** Monthly present-rate over the last 6 months of recorded attendance — the "Attendance Trend" chart. */
async function getAttendanceTrend(tenantId: string, range: HrDashboardRange) {
  const rows = await db
    .select({
      month: sql<string>`to_char(${attendance.attendanceDate}, 'YYYY-MM')`,
      status: attendance.status,
      total: count(),
    })
    .from(attendance)
    .innerJoin(employees, eq(employees.id, attendance.employeeId))
    .where(and(eq(attendance.tenantId, tenantId), ...employeeConditions(tenantId, range)))
    .groupBy(sql`to_char(${attendance.attendanceDate}, 'YYYY-MM')`, attendance.status)
    .orderBy(sql`to_char(${attendance.attendanceDate}, 'YYYY-MM')`);

  const byMonth = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const bucket = byMonth.get(r.month) ?? {};
    bucket[r.status] = num(r.total);
    byMonth.set(r.month, bucket);
  }

  return [...byMonth.entries()].slice(-6).map(([month, by]) => {
    const rostered = Object.values(by).reduce((sum, v) => sum + v, 0);
    const expected = rostered - (by['WEEKLY_OFF'] ?? 0) - (by['HOLIDAY'] ?? 0);
    const present = (by['PRESENT'] ?? 0) + (by['HALF_DAY'] ?? 0) + (by['ON_OD'] ?? 0);
    return { month, presentPercent: expected > 0 ? Math.round((present / expected) * 1000) / 10 : 0 };
  });
}

/** Approved leave days per month over the last 6 months — the "Leave Trend" chart. */
async function getLeaveTrend(tenantId: string, range: HrDashboardRange) {
  const rows = await db
    .select({
      month: sql<string>`to_char(${leaveRequests.fromDate}, 'YYYY-MM')`,
      days: sql<string>`coalesce(sum(${leaveRequests.totalDays}), 0)`,
    })
    .from(leaveRequests)
    .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
    .where(
      and(
        eq(leaveRequests.tenantId, tenantId),
        isNull(leaveRequests.deletedAt),
        eq(leaveRequests.status, 'APPROVED'),
        ...employeeConditions(tenantId, range),
      ),
    )
    .groupBy(sql`to_char(${leaveRequests.fromDate}, 'YYYY-MM')`)
    .orderBy(sql`to_char(${leaveRequests.fromDate}, 'YYYY-MM')`);

  return rows.slice(-6).map((r) => ({ month: r.month, days: num(r.days) }));
}

/** Approved overtime paid per month, off the payslip lines — the "Overtime Cost" chart. */
async function getOvertimeCost(tenantId: string) {
  const rows = await db
    .select({
      year: payrollRuns.year,
      month: payrollRuns.month,
      amount: sql<string>`coalesce(sum(${payslipItems.amount}), 0)`,
    })
    .from(payslipItems)
    .innerJoin(payslips, eq(payslips.id, payslipItems.payslipId))
    .innerJoin(payrollRuns, eq(payrollRuns.id, payslips.payrollRunId))
    .where(and(eq(payslipItems.tenantId, tenantId), eq(payslipItems.componentCode, 'OVERTIME'), sql`${payrollRuns.status} <> 'CANCELLED'`))
    .groupBy(payrollRuns.year, payrollRuns.month)
    .orderBy(desc(payrollRuns.year), desc(payrollRuns.month))
    .limit(12);

  return rows.map((r) => ({ month: `${r.year}-${String(r.month).padStart(2, '0')}`, amount: num(r.amount) })).reverse();
}

/**
 * Loss-of-pay cost per month, estimated from each payslip's own day rate
 * (`grossEarnings / (payableDays + lopDays)` — the full period's days) since
 * LOP is stored as days on the payslip, never as a rupee figure of its own.
 */
async function getLopCost(tenantId: string) {
  const rows = await db
    .select({
      year: payrollRuns.year,
      month: payrollRuns.month,
      grossEarnings: payslips.grossEarnings,
      payableDays: payslips.payableDays,
      lopDays: payslips.lopDays,
    })
    .from(payslips)
    .innerJoin(payrollRuns, eq(payrollRuns.id, payslips.payrollRunId))
    .where(and(eq(payslips.tenantId, tenantId), sql`${payrollRuns.status} <> 'CANCELLED'`, sql`${payslips.lopDays} > 0`));

  const byMonth = new Map<string, number>();
  for (const r of rows) {
    const totalDays = num(r.payableDays) + num(r.lopDays);
    if (totalDays <= 0) continue;
    const dailyRate = num(r.grossEarnings) / totalDays;
    const key = `${r.year}-${String(r.month).padStart(2, '0')}`;
    byMonth.set(key, (byMonth.get(key) ?? 0) + dailyRate * num(r.lopDays));
  }

  return [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12)
    .map(([month, amount]) => ({ month, amount: Math.round(amount * 100) / 100 }));
}

/** Leave taken inside the range, by type, plus what is still waiting on somebody. */
async function getLeave(tenantId: string, range: HrDashboardRange) {
  const conditions = [
    eq(leaveRequests.tenantId, tenantId),
    isNull(leaveRequests.deletedAt),
    ...employeeConditions(tenantId, range),
  ];
  if (range.dateFrom) conditions.push(gte(leaveRequests.fromDate, range.dateFrom));
  if (range.dateTo) conditions.push(lte(leaveRequests.fromDate, range.dateTo));

  const [byType, pending] = await Promise.all([
    db
      .select({
        leaveTypeId: leaveTypes.id,
        leaveTypeName: leaveTypes.name,
        requests: count(),
        days: sql<string>`coalesce(sum(${leaveRequests.totalDays}), 0)`,
      })
      .from(leaveRequests)
      .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .where(and(...conditions, eq(leaveRequests.status, 'APPROVED')))
      .groupBy(leaveTypes.id, leaveTypes.name)
      .orderBy(desc(sql`coalesce(sum(${leaveRequests.totalDays}), 0)`))
      .limit(10),
    db
      .select({ total: count(), days: sql<string>`coalesce(sum(${leaveRequests.totalDays}), 0)` })
      .from(leaveRequests)
      .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
      .where(and(...conditions, eq(leaveRequests.status, 'PENDING'))),
  ]);

  return {
    byType: byType.map((r) => ({
      leaveTypeId: r.leaveTypeId,
      leaveTypeName: r.leaveTypeName,
      requests: num(r.requests),
      days: num(r.days),
    })),
    approvedDays: byType.reduce((sum, r) => sum + num(r.days), 0),
    pendingRequests: num(pending[0]?.total),
    pendingDays: num(pending[0]?.days),
  };
}

/**
 * Everything waiting on a decision, in one count.
 *
 * Worth a single section rather than four: whoever looks at this dashboard is
 * asking "what is stuck on me", and the answer spans leave, OD, permission and
 * overtime alike.
 */
async function getPendingApprovals(tenantId: string, range: HrDashboardRange) {
  const base = employeeConditions(tenantId, range);

  const pendingOf = async (table: typeof onDutyRequests | typeof permissionRequests | typeof overtimeClaims) => {
    const rows = await db
      .select({ total: count() })
      .from(table)
      .innerJoin(employees, eq(employees.id, table.employeeId))
      .where(and(eq(table.tenantId, tenantId), eq(table.status, 'PENDING'), isNull(table.deletedAt), ...base));
    return num(rows[0]?.total);
  };

  const [leave, onDuty, permission, overtime, exitsInClearance] = await Promise.all([
    db
      .select({ total: count() })
      .from(leaveRequests)
      .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
      .where(
        and(
          eq(leaveRequests.tenantId, tenantId),
          eq(leaveRequests.status, 'PENDING'),
          isNull(leaveRequests.deletedAt),
          ...base,
        ),
      )
      .then((r) => num(r[0]?.total)),
    pendingOf(onDutyRequests),
    pendingOf(permissionRequests),
    pendingOf(overtimeClaims),
    db
      .select({ total: count() })
      .from(employeeExits)
      .innerJoin(employees, eq(employees.id, employeeExits.employeeId))
      .where(
        and(
          eq(employeeExits.tenantId, tenantId),
          sql`${employeeExits.status} in ('INITIATED', 'IN_CLEARANCE')`,
          isNull(employeeExits.deletedAt),
          ...base,
        ),
      )
      .then((r) => num(r[0]?.total)),
  ]);

  return {
    leave,
    onDuty,
    permission,
    overtime,
    exitsInClearance,
    total: leave + onDuty + permission + overtime,
  };
}

/**
 * The most recent payroll run and what it cost.
 *
 * Summed off the payslips rather than read from the run, so the figure on the
 * dashboard is the total of what was actually issued.
 */
async function getPayroll(tenantId: string) {
  const [latest] = await db
    .select({
      id: payrollRuns.id,
      documentNumber: payrollRuns.documentNumber,
      year: payrollRuns.year,
      month: payrollRuns.month,
      status: payrollRuns.status,
      periodStart: payrollRuns.periodStart,
      periodEnd: payrollRuns.periodEnd,
    })
    .from(payrollRuns)
    .where(and(eq(payrollRuns.tenantId, tenantId), isNull(payrollRuns.deletedAt)))
    .orderBy(desc(payrollRuns.year), desc(payrollRuns.month))
    .limit(1);

  if (!latest) return null;

  const [totals] = await db
    .select({
      employees: count(),
      gross: sql<string>`coalesce(sum(${payslips.grossEarnings}), 0)`,
      deductions: sql<string>`coalesce(sum(${payslips.totalDeductions}), 0)`,
      net: sql<string>`coalesce(sum(${payslips.netPay}), 0)`,
    })
    .from(payslips)
    .where(and(eq(payslips.tenantId, tenantId), eq(payslips.payrollRunId, latest.id)));

  return {
    ...latest,
    employees: num(totals?.employees),
    gross: num(totals?.gross),
    deductions: num(totals?.deductions),
    net: num(totals?.net),
  };
}

/** Net pay cost by department, off the most recent run's payslips — the department name is what was snapshotted onto the payslip, not looked up again from today's employee record. */
async function getDepartmentSalaryCost(tenantId: string) {
  const [latest] = await db
    .select({ id: payrollRuns.id })
    .from(payrollRuns)
    .where(and(eq(payrollRuns.tenantId, tenantId), isNull(payrollRuns.deletedAt)))
    .orderBy(desc(payrollRuns.year), desc(payrollRuns.month))
    .limit(1);
  if (!latest) return [];

  const rows = await db
    .select({
      department: sql<string>`coalesce(${payslips.department}, 'Unassigned')`,
      net: sql<string>`coalesce(sum(${payslips.netPay}), 0)`,
    })
    .from(payslips)
    .where(and(eq(payslips.tenantId, tenantId), eq(payslips.payrollRunId, latest.id)))
    .groupBy(payslips.department)
    .orderBy(desc(sql`coalesce(sum(${payslips.netPay}), 0)`))
    .limit(12);

  return rows.map((r) => ({ department: r.department, net: num(r.net) }));
}

/** Gross/net across the last 12 runs — read from the run's own stored totals, not resummed from payslips, since that is the figure the run itself was approved against. */
async function getPayrollCostTrend(tenantId: string) {
  const rows = await db
    .select({
      year: payrollRuns.year,
      month: payrollRuns.month,
      gross: payrollRuns.grossEarnings,
      net: payrollRuns.netPayable,
    })
    .from(payrollRuns)
    .where(and(eq(payrollRuns.tenantId, tenantId), isNull(payrollRuns.deletedAt), sql`${payrollRuns.status} <> 'CANCELLED'`))
    .orderBy(desc(payrollRuns.year), desc(payrollRuns.month))
    .limit(12);

  return rows
    .map((r) => ({ month: `${r.year}-${String(r.month).padStart(2, '0')}`, gross: num(r.gross), net: num(r.net) }))
    .reverse();
}

/**
 * Whether each module has recorded anything yet.
 *
 * Asked of the tables rather than declared in code, so a section starts showing
 * figures the moment its module is genuinely in use, and stays honestly blank
 * until then.
 */
async function getAvailability(tenantId: string) {
  const anyRow = async (table: typeof attendance | typeof leaveRequests | typeof onDutyRequests | typeof payrollRuns) => {
    const rows = await db.select({ id: table.id }).from(table).where(eq(table.tenantId, tenantId)).limit(1);
    return rows.length > 0;
  };

  const [attendanceReady, leaveReady, odReady, payrollReady] = await Promise.all([
    anyRow(attendance),
    anyRow(leaveRequests),
    anyRow(onDutyRequests),
    anyRow(payrollRuns),
  ]);

  return { attendance: attendanceReady, leave: leaveReady, od: odReady, payroll: payrollReady };
}

export async function getHrDashboard(tenantId: string, range: HrDashboardRange) {
  const [
    headcount,
    movement,
    byDepartment,
    workforceTrend,
    celebrations,
    today,
    leave,
    pendingApprovals,
    payroll,
    availability,
    documentsExpiring,
    probationDue,
    confirmationDue,
    complianceAlerts,
    byGender,
    byEmploymentType,
    byBranch,
    departmentSalaryCost,
    payrollCostTrend,
    attendanceTrend,
    leaveTrend,
    overtimeCost,
    lopCost,
  ] = await Promise.all([
    getHeadcount(tenantId, range),
    getMovement(tenantId, range),
    getByDepartment(tenantId, range),
    getWorkforceTrend(tenantId, range),
    getCelebrations(tenantId),
    getToday(tenantId, range),
    getLeave(tenantId, range),
    getPendingApprovals(tenantId, range),
    getPayroll(tenantId),
    getAvailability(tenantId),
    getDocumentsExpiring(tenantId, range),
    getProbationDue(tenantId, range),
    getConfirmationDue(tenantId, range),
    getComplianceAlerts(tenantId),
    getByGender(tenantId, range),
    getByEmploymentType(tenantId, range),
    getByBranch(tenantId, range),
    getDepartmentSalaryCost(tenantId),
    getPayrollCostTrend(tenantId),
    getAttendanceTrend(tenantId, range),
    getLeaveTrend(tenantId, range),
    getOvertimeCost(tenantId),
    getLopCost(tenantId),
  ]);

  return {
    headcount,
    movement,
    byDepartment,
    workforceTrend,
    celebrations,
    today,
    leave,
    pendingApprovals,
    payroll,
    documentsExpiring,
    probationDue,
    confirmationDue,
    complianceAlerts,
    byGender,
    byEmploymentType,
    byBranch,
    departmentSalaryCost,
    payrollCostTrend,
    attendanceTrend,
    leaveTrend,
    overtimeCost,
    lopCost,
    /*
     * Measured, not declared. A section whose module has recorded nothing shows
     * as untracked instead of as a zero that looks like a real measurement.
     */
    availability,
  };
}
