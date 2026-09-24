import { and, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import type { ApplySelfLeaveInput, RaiseSelfClaimInput, SelfPeriodQuery } from '@pon/shared';

import {
  attendance,
  branches,
  db,
  departments,
  designations,
  employeeExits,
  employeeLoans,
  employees,
  employmentStatuses,
  grades,
  leaveBalances,
  leaveRequests,
  leaveTypes,
  onDutyRequests,
  overtimeClaims,
  payrollRuns,
  payslipItems,
  payslips,
  permissionRequests,
  reimbursementClaims,
} from '../db';
import { ForbiddenError, NotFoundError } from '@/lib/http';
import { getSelfEmployeeId } from './hr-scope.service';
import { availableOf, cancelLeaveRequest, createLeaveRequest, previewLeave } from './leave.service';
import { createReimbursement, cancelReimbursement } from './loan.service';
import { periodBounds } from './payroll-run.service';

/**
 * Employee self-service (spec §45).
 *
 * The master prompt is absolute about this: an employee must never reach
 * another employee's salary, payslip, bank details, documents, payroll or tax
 * information. So rather than bolting scope checks onto the HR routes, this is
 * a separate namespace that takes no employee id at all — every function starts
 * from `self()`, which resolves the employee from the session. There is nothing
 * to tamper with.
 *
 * Anything addressed by its own id (a payslip, a leave request) is still
 * checked for ownership before it is returned, because those ids are guessable
 * and a 404 for somebody else's row is the only acceptable answer.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/**
 * The employee behind the current login.
 *
 * A user with no employee record is not an error in the data — an accountant
 * may have a login and no employment — but self-service has nothing to show
 * them, and saying so plainly beats an empty screen.
 */
async function self(): Promise<string> {
  const employeeId = await getSelfEmployeeId();
  if (!employeeId) {
    throw new ForbiddenError('NO_EMPLOYEE_RECORD');
  }
  return employeeId;
}

/* ------------------------------------------------------------------ */
/* Profile                                                             */
/* ------------------------------------------------------------------ */

/**
 * The employee's own record.
 *
 * Deliberately narrower than the HR-side employee detail: it carries who they
 * are and where they sit, not the salary structure, the bank account or the
 * documents — each of which has its own screen and its own decision about what
 * an employee may see of their own file.
 */
export async function getSelfProfile(tenantId: string) {
  const employeeId = await self();

  const [row] = await db
    .select({
      id: employees.id,
      employeeCode: employees.employeeCode,
      firstName: employees.firstName,
      lastName: employees.lastName,
      officialEmail: employees.officialEmail,
      personalEmail: employees.personalEmail,
      mobile: employees.mobile,
      dateOfBirth: employees.dateOfBirth,
      gender: employees.gender,
      joiningDate: employees.joiningDate,
      confirmationDate: employees.confirmationDate,
      designation: designations.name,
      department: departments.name,
      grade: grades.name,
      branch: branches.name,
      employmentStatus: employmentStatuses.name,
      employmentBehaviour: employmentStatuses.behaviour,
    })
    .from(employees)
    .leftJoin(designations, eq(designations.id, employees.designationId))
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(grades, eq(grades.id, employees.gradeId))
    .leftJoin(branches, eq(branches.id, employees.branchId))
    .leftJoin(employmentStatuses, eq(employmentStatuses.id, employees.employmentStatusId))
    .where(and(eq(employees.tenantId, tenantId), eq(employees.id, employeeId), isNull(employees.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Employee');

  /*
   * An exit in progress is shown to the employee it belongs to, because the
   * dates are theirs and they usually already know them. The settlement is
   * not: it is still being worked out, and a figure that is going to change
   * is worse than no figure.
   */
  const [exit] = await db
    .select({
      noticeDate: employeeExits.noticeDate,
      lastWorkingDate: employeeExits.lastWorkingDate,
      status: employeeExits.status,
    })
    .from(employeeExits)
    .where(
      and(
        eq(employeeExits.tenantId, tenantId),
        eq(employeeExits.employeeId, employeeId),
        sql`${employeeExits.status} <> 'CANCELLED'`,
        isNull(employeeExits.deletedAt),
      ),
    )
    .limit(1);

  const year = new Date().getUTCFullYear();
  const balances = await selfLeaveBalances(tenantId, employeeId, year);

  return {
    ...row,
    exit: exit ?? null,
    leaveSummary: {
      year,
      available: round2(balances.reduce((sum, b) => sum + Math.max(0, b.available), 0)),
      types: balances.length,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Attendance                                                          */
/* ------------------------------------------------------------------ */

/**
 * The employee's own month, day by day.
 *
 * Each row carries the shift timings as they were on the day, because they are
 * snapshotted onto the attendance row — so a roster change next month does not
 * restate what somebody was asked to work last month.
 */
export async function getSelfAttendance(tenantId: string, query: SelfPeriodQuery) {
  const employeeId = await self();
  const { periodStart, periodEnd } = periodBounds(query.year, query.month);

  const days = await db
    .select({
      id: attendance.id,
      attendanceDate: attendance.attendanceDate,
      status: attendance.status,
      shiftCode: attendance.shiftCode,
      shiftStartTime: attendance.shiftStartTime,
      shiftEndTime: attendance.shiftEndTime,
      checkIn: attendance.checkIn,
      checkOut: attendance.checkOut,
      workedMinutes: attendance.workedMinutes,
      lateMinutes: attendance.lateMinutes,
      earlyOutMinutes: attendance.earlyOutMinutes,
      overtimeMinutes: attendance.overtimeMinutes,
      permissionMinutes: attendance.permissionMinutes,
      payableDays: attendance.payableDays,
      source: attendance.source,
      remarks: attendance.remarks,
    })
    .from(attendance)
    .where(
      and(
        eq(attendance.tenantId, tenantId),
        eq(attendance.employeeId, employeeId),
        gte(attendance.attendanceDate, periodStart),
        lte(attendance.attendanceDate, periodEnd),
      ),
    )
    .orderBy(attendance.attendanceDate);

  // A weekly off or a holiday is not a day somebody failed to turn up for, so
  // neither counts toward the working days the summary is measured against.
  const worked = days.filter((d) => d.status !== 'WEEKLY_OFF' && d.status !== 'HOLIDAY');
  const summary = {
    periodStart,
    periodEnd,
    payableDays: round2(days.reduce((sum, d) => sum + num(d.payableDays), 0)),
    workingDays: worked.length,
    present: worked.filter((d) => num(d.payableDays) > 0).length,
    absent: worked.filter((d) => num(d.payableDays) === 0).length,
    lateMinutes: worked.reduce((sum, d) => sum + (d.lateMinutes ?? 0), 0),
    overtimeMinutes: days.reduce((sum, d) => sum + (d.overtimeMinutes ?? 0), 0),
  };

  return { summary, days };
}

/* ------------------------------------------------------------------ */
/* Payslips                                                            */
/* ------------------------------------------------------------------ */

/** Only published payslips: an unpublished one belongs to a run still being worked on. */
export async function listSelfPayslips(tenantId: string) {
  const employeeId = await self();

  return db
    .select({
      id: payslips.id,
      documentNumber: payslips.documentNumber,
      year: payrollRuns.year,
      month: payrollRuns.month,
      periodStart: payrollRuns.periodStart,
      periodEnd: payrollRuns.periodEnd,
      payableDays: payslips.payableDays,
      grossEarnings: payslips.grossEarnings,
      totalDeductions: payslips.totalDeductions,
      netPay: payslips.netPay,
      publishedAt: payslips.publishedAt,
    })
    .from(payslips)
    .innerJoin(payrollRuns, eq(payrollRuns.id, payslips.payrollRunId))
    .where(and(eq(payslips.tenantId, tenantId), eq(payslips.employeeId, employeeId), eq(payslips.isPublished, true)))
    .orderBy(desc(payrollRuns.year), desc(payrollRuns.month));
}

/**
 * One of the employee's own payslips, with every line.
 *
 * The ownership check is the point of this function existing at all rather
 * than reusing `getPayslip`: a payslip id is guessable, and somebody else's
 * payslip has to read as missing, not as forbidden.
 */
export async function getSelfPayslip(tenantId: string, id: string) {
  const employeeId = await self();

  const [row] = await db
    .select({
      slip: payslips,
      year: payrollRuns.year,
      month: payrollRuns.month,
      periodStart: payrollRuns.periodStart,
      periodEnd: payrollRuns.periodEnd,
    })
    .from(payslips)
    .innerJoin(payrollRuns, eq(payrollRuns.id, payslips.payrollRunId))
    .where(
      and(
        eq(payslips.tenantId, tenantId),
        eq(payslips.id, id),
        eq(payslips.employeeId, employeeId),
        eq(payslips.isPublished, true),
      ),
    )
    .limit(1);
  if (!row) throw new NotFoundError('Payslip');

  const items = await db
    .select()
    .from(payslipItems)
    .where(eq(payslipItems.payslipId, id))
    .orderBy(payslipItems.displayOrder);

  return {
    ...row.slip,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
    items,
  };
}

/* ------------------------------------------------------------------ */
/* Leave                                                               */
/* ------------------------------------------------------------------ */

async function selfLeaveBalances(tenantId: string, employeeId: string, year: number) {
  const rows = await db
    .select({
      leaveTypeId: leaveTypes.id,
      code: leaveTypes.code,
      name: leaveTypes.name,
      isPaid: leaveTypes.isPaid,
      allowHalfDay: leaveTypes.allowHalfDay,
      requiresDocument: leaveTypes.requiresDocument,
      minNoticeDays: leaveTypes.minNoticeDays,
      openingBalance: leaveBalances.openingBalance,
      accrued: leaveBalances.accrued,
      taken: leaveBalances.taken,
      encashed: leaveBalances.encashed,
      adjusted: leaveBalances.adjusted,
      reserved: leaveBalances.reserved,
    })
    .from(leaveBalances)
    .innerJoin(leaveTypes, eq(leaveTypes.id, leaveBalances.leaveTypeId))
    .where(
      and(eq(leaveBalances.tenantId, tenantId), eq(leaveBalances.employeeId, employeeId), eq(leaveBalances.year, year)),
    )
    .orderBy(leaveTypes.name);

  return rows.map((row) => ({
    ...row,
    // Recomputed here rather than read from a stored column, for the same
    // reason the ledger exists: the rows are the truth, the total is a view.
    available: availableOf(row),
  }));
}

/** Balances and requests for a year, which is how an employee actually thinks about leave. */
export async function getSelfLeave(tenantId: string, year: number) {
  const employeeId = await self();

  const [balances, requests] = await Promise.all([
    selfLeaveBalances(tenantId, employeeId, year),
    db
      .select({
        id: leaveRequests.id,
        documentNumber: leaveRequests.documentNumber,
        leaveTypeName: leaveTypes.name,
        fromDate: leaveRequests.fromDate,
        toDate: leaveRequests.toDate,
        fromPortion: leaveRequests.fromPortion,
        toPortion: leaveRequests.toPortion,
        totalDays: leaveRequests.totalDays,
        balanceAtRequest: leaveRequests.balanceAtRequest,
        reason: leaveRequests.reason,
        status: leaveRequests.status,
        decisionRemarks: leaveRequests.decisionRemarks,
        decidedAt: leaveRequests.decidedAt,
        createdAt: leaveRequests.createdAt,
      })
      .from(leaveRequests)
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .where(
        and(
          eq(leaveRequests.tenantId, tenantId),
          eq(leaveRequests.employeeId, employeeId),
          gte(leaveRequests.fromDate, `${year}-01-01`),
          lte(leaveRequests.fromDate, `${year}-12-31`),
          isNull(leaveRequests.deletedAt),
        ),
      )
      .orderBy(desc(leaveRequests.fromDate)),
  ]);

  return { year, balances, requests };
}

/** What a request would cost, before committing to it. */
export async function previewSelfLeave(tenantId: string, input: ApplySelfLeaveInput) {
  const employeeId = await self();
  return previewLeave(tenantId, { ...input, employeeId, documentId: input.documentId ?? null });
}

export async function applySelfLeave(tenantId: string, input: ApplySelfLeaveInput, userId: string | null) {
  const employeeId = await self();
  return createLeaveRequest(tenantId, { ...input, employeeId, documentId: input.documentId ?? null }, userId);
}

/** Withdrawing one's own request. Somebody else's reads as missing. */
export async function cancelSelfLeave(tenantId: string, id: string, userId: string | null) {
  const employeeId = await self();
  await assertOwnLeaveRequest(tenantId, id, employeeId);
  return cancelLeaveRequest(tenantId, id, userId);
}

async function assertOwnLeaveRequest(tenantId: string, id: string, employeeId: string) {
  const [row] = await db
    .select({ id: leaveRequests.id })
    .from(leaveRequests)
    .where(
      and(
        eq(leaveRequests.tenantId, tenantId),
        eq(leaveRequests.id, id),
        eq(leaveRequests.employeeId, employeeId),
        isNull(leaveRequests.deletedAt),
      ),
    )
    .limit(1);
  if (!row) throw new NotFoundError('Leave request');
}

/* ------------------------------------------------------------------ */
/* Requests raised about the employee                                  */
/* ------------------------------------------------------------------ */

/** On-duty, permission and overtime, in one read — they are one list to the person who raised them. */
export async function getSelfRequests(tenantId: string, year: number) {
  const employeeId = await self();
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;

  const [onDuty, permissions, overtime] = await Promise.all([
    db
      .select({
        id: onDutyRequests.id,
        documentNumber: onDutyRequests.documentNumber,
        fromDate: onDutyRequests.fromDate,
        toDate: onDutyRequests.toDate,
        purpose: onDutyRequests.purpose,
        location: onDutyRequests.location,
        workingDays: onDutyRequests.workingDays,
        reason: onDutyRequests.reason,
        status: onDutyRequests.status,
        decisionRemarks: onDutyRequests.decisionRemarks,
      })
      .from(onDutyRequests)
      .where(
        and(
          eq(onDutyRequests.tenantId, tenantId),
          eq(onDutyRequests.employeeId, employeeId),
          gte(onDutyRequests.fromDate, from),
          lte(onDutyRequests.fromDate, to),
          isNull(onDutyRequests.deletedAt),
        ),
      )
      .orderBy(desc(onDutyRequests.fromDate)),
    db
      .select({
        id: permissionRequests.id,
        documentNumber: permissionRequests.documentNumber,
        permissionDate: permissionRequests.permissionDate,
        fromTime: permissionRequests.fromTime,
        toTime: permissionRequests.toTime,
        minutes: permissionRequests.minutes,
        reason: permissionRequests.reason,
        status: permissionRequests.status,
        decisionRemarks: permissionRequests.decisionRemarks,
      })
      .from(permissionRequests)
      .where(
        and(
          eq(permissionRequests.tenantId, tenantId),
          eq(permissionRequests.employeeId, employeeId),
          gte(permissionRequests.permissionDate, from),
          lte(permissionRequests.permissionDate, to),
          isNull(permissionRequests.deletedAt),
        ),
      )
      .orderBy(desc(permissionRequests.permissionDate)),
    db
      .select({
        id: overtimeClaims.id,
        documentNumber: overtimeClaims.documentNumber,
        overtimeDate: overtimeClaims.overtimeDate,
        claimedMinutes: overtimeClaims.claimedMinutes,
        approvedMinutes: overtimeClaims.approvedMinutes,
        reason: overtimeClaims.reason,
        status: overtimeClaims.status,
        decisionRemarks: overtimeClaims.decisionRemarks,
      })
      .from(overtimeClaims)
      .where(
        and(
          eq(overtimeClaims.tenantId, tenantId),
          eq(overtimeClaims.employeeId, employeeId),
          gte(overtimeClaims.overtimeDate, from),
          lte(overtimeClaims.overtimeDate, to),
          isNull(overtimeClaims.deletedAt),
        ),
      )
      .orderBy(desc(overtimeClaims.overtimeDate)),
  ]);

  return { year, onDuty, permissions, overtime };
}

/* ------------------------------------------------------------------ */
/* Money owed in both directions                                       */
/* ------------------------------------------------------------------ */

/**
 * The employee's own loans and claims.
 *
 * Loans carry the balance and the instalment but not the schedule: what an
 * employee needs is what is still owed and what comes out next month.
 */
export async function getSelfMoney(tenantId: string) {
  const employeeId = await self();

  const [loans, claims] = await Promise.all([
    db
      .select({
        id: employeeLoans.id,
        documentNumber: employeeLoans.documentNumber,
        kind: employeeLoans.kind,
        principalAmount: employeeLoans.principalAmount,
        emiAmount: employeeLoans.emiAmount,
        outstandingPrincipal: employeeLoans.outstandingPrincipal,
        totalRepaid: employeeLoans.totalRepaid,
        tenureMonths: employeeLoans.tenureMonths,
        status: employeeLoans.status,
        requestDate: employeeLoans.requestDate,
        disbursedDate: employeeLoans.disbursedDate,
        purpose: employeeLoans.purpose,
      })
      .from(employeeLoans)
      .where(
        and(
          eq(employeeLoans.tenantId, tenantId),
          eq(employeeLoans.employeeId, employeeId),
          isNull(employeeLoans.deletedAt),
        ),
      )
      .orderBy(desc(employeeLoans.requestDate)),
    db
      .select({
        id: reimbursementClaims.id,
        documentNumber: reimbursementClaims.documentNumber,
        category: reimbursementClaims.category,
        expenseDate: reimbursementClaims.expenseDate,
        claimedAmount: reimbursementClaims.claimedAmount,
        approvedAmount: reimbursementClaims.approvedAmount,
        description: reimbursementClaims.description,
        status: reimbursementClaims.status,
        decisionRemarks: reimbursementClaims.decisionRemarks,
      })
      .from(reimbursementClaims)
      .where(
        and(
          eq(reimbursementClaims.tenantId, tenantId),
          eq(reimbursementClaims.employeeId, employeeId),
          isNull(reimbursementClaims.deletedAt),
        ),
      )
      .orderBy(desc(reimbursementClaims.expenseDate)),
  ]);

  return {
    loans,
    claims,
    outstanding: round2(
      loans.filter((l) => l.status === 'DISBURSED').reduce((sum, l) => sum + num(l.outstandingPrincipal), 0),
    ),
    awaitingPayment: round2(
      claims.filter((c) => c.status === 'APPROVED').reduce((sum, c) => sum + num(c.approvedAmount), 0),
    ),
  };
}

export async function raiseSelfClaim(tenantId: string, input: RaiseSelfClaimInput, userId: string | null) {
  const employeeId = await self();
  return createReimbursement(tenantId, { ...input, employeeId, documentId: input.documentId ?? null, isTaxable: false }, userId);
}

/** Withdrawing one's own claim. Somebody else's reads as missing. */
export async function withdrawSelfClaim(tenantId: string, id: string, userId: string | null) {
  const employeeId = await self();

  const [row] = await db
    .select({ id: reimbursementClaims.id })
    .from(reimbursementClaims)
    .where(
      and(
        eq(reimbursementClaims.tenantId, tenantId),
        eq(reimbursementClaims.id, id),
        eq(reimbursementClaims.employeeId, employeeId),
        isNull(reimbursementClaims.deletedAt),
      ),
    )
    .limit(1);
  if (!row) throw new NotFoundError('Claim');

  return cancelReimbursement(tenantId, id, userId);
}

/** The employee's own shift, so "what time am I in tomorrow" has an answer. */
export async function getSelfShift(tenantId: string) {
  const employeeId = await self();
  const today = new Date().toISOString().slice(0, 10);

  const [row] = await db
    .select({
      status: attendance.status,
      shiftCode: attendance.shiftCode,
      shiftStartTime: attendance.shiftStartTime,
      shiftEndTime: attendance.shiftEndTime,
    })
    .from(attendance)
    .where(
      and(eq(attendance.tenantId, tenantId), eq(attendance.employeeId, employeeId), eq(attendance.attendanceDate, today)),
    )
    .limit(1);

  return row ?? null;
}

/** Leave types the employee may apply under, so the form offers only real options. */
export async function listSelfLeaveTypes(tenantId: string) {
  await self();
  return db
    .select({
      id: leaveTypes.id,
      code: leaveTypes.code,
      name: leaveTypes.name,
      isPaid: leaveTypes.isPaid,
      allowHalfDay: leaveTypes.allowHalfDay,
      requiresDocument: leaveTypes.requiresDocument,
      minNoticeDays: leaveTypes.minNoticeDays,
      maxConsecutiveDays: leaveTypes.maxConsecutiveDays,
    })
    .from(leaveTypes)
    .where(and(eq(leaveTypes.tenantId, tenantId), eq(leaveTypes.isActive, true), isNull(leaveTypes.deletedAt)))
    .orderBy(leaveTypes.name);
}

