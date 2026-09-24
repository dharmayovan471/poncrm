import { and, asc, count, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import type { PayrollValidationIssue } from '@pon/db';

import {
  attendance,
  attendancePeriodLocks,
  db,
  employeeLoans,
  loanRepayments,
  reimbursementClaims,
  employees,
  employmentStatuses,
  employeeBankAccounts,
  departments,
  designations,
  leaveTypes,
  leaveRequestDays,
  leaveRequests,
  overtimeClaims,
  payrollRuns,
  payrollSettings,
  payslipItems,
  payslips,
  salaryStructureItems,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { nextDocumentNumber, type DbLike } from './number-series.service';
import { getStructureOnDate } from './salary-structure.service';
import { loansDueForPeriod, recomputeLoanBalance, reimbursementsDueForPeriod } from './loan.service';
import {
  calculateEsi,
  calculateLwf,
  calculatePf,
  calculatePt,
  calculateTds,
  getRateOnDate,
  getStatutorySettings,
  missingRates,
} from './statutory.service';
import { datesBetween, getShiftOnDate, holidayMap, isWeeklyOff } from './shift.service';

/**
 * The payroll run (spec §35–38).
 *
 * Calculation is a snapshot, not a query. Every figure a payslip shows is
 * written onto the payslip and its items — the component name, the rule that
 * produced the amount, the wage base a statutory deduction was taken on. The
 * masters those came from can all change afterwards and the payslip still
 * reconciles.
 *
 * A run may be calculated at any time — that is how you find out what is still
 * wrong. It may not be *approved* while validation reports an error, and an
 * unlocked attendance period is one of those errors: paying against a register
 * somebody is still editing is how people get paid for days that were later
 * marked absent.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/* ------------------------------------------------------------------ */
/* Period arithmetic                                                   */
/* ------------------------------------------------------------------ */

export function periodBounds(year: number, month: number) {
  const periodStart = `${year}-${String(month).padStart(2, '0')}-01`;
  const periodEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { periodStart, periodEnd };
}

/**
 * The number of days a month's salary is divided by.
 *
 * There is no correct answer here, only a configured one — which is why
 * `lopBasis` is a tenant setting and why the basis used is copied onto the run.
 */
export async function payrollDaysFor(
  tenantId: string,
  employeeId: string,
  basis: string,
  periodStart: string,
  periodEnd: string,
  conn: DbLike = db,
): Promise<number> {
  const calendarDays = datesBetween(periodStart, periodEnd).length;
  if (basis === 'FIXED_30') return 30;
  if (basis === 'CALENDAR_DAYS') return calendarDays;

  // WORKING_DAYS: the month less this employee's weekly offs and the holidays.
  const holidays = await holidayMap(tenantId, periodStart, periodEnd, conn);
  let working = 0;
  for (const date of datesBetween(periodStart, periodEnd)) {
    if (holidays.has(date)) continue;
    const shift = await getShiftOnDate(tenantId, employeeId, date, conn);
    if (shift && isWeeklyOff(shift, date)) continue;
    working += 1;
  }
  return working || calendarDays;
}

/* ------------------------------------------------------------------ */
/* Runs                                                                */
/* ------------------------------------------------------------------ */

export async function listRuns(tenantId: string) {
  return db
    .select()
    .from(payrollRuns)
    .where(and(eq(payrollRuns.tenantId, tenantId), isNull(payrollRuns.deletedAt)))
    .orderBy(desc(payrollRuns.year), desc(payrollRuns.month));
}

export async function getRun(tenantId: string, id: string, conn: DbLike = db) {
  const [row] = await conn
    .select()
    .from(payrollRuns)
    .where(and(eq(payrollRuns.tenantId, tenantId), eq(payrollRuns.id, id), isNull(payrollRuns.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Payroll run');
  return row;
}

export async function createRun(tenantId: string, year: number, month: number, userId: string | null) {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ documentNumber: payrollRuns.documentNumber, status: payrollRuns.status })
      .from(payrollRuns)
      .where(
        and(
          eq(payrollRuns.tenantId, tenantId),
          eq(payrollRuns.year, year),
          eq(payrollRuns.month, month),
          sql`${payrollRuns.status} <> 'CANCELLED'`,
          isNull(payrollRuns.deletedAt),
        ),
      )
      .limit(1);
    if (existing) {
      throw new ConflictError(`${existing.documentNumber} already covers ${month}/${year} and is ${existing.status.toLowerCase()}.`);
    }

    const { periodStart, periodEnd } = periodBounds(year, month);
    const documentNumber = await nextDocumentNumber(tx, tenantId, 'PAYROLL_RUN');

    const [run] = await tx
      .insert(payrollRuns)
      .values({ tenantId, documentNumber, year, month, periodStart, periodEnd, createdBy: userId, updatedBy: userId })
      .returning();
    return run!;
  });
}

/* ------------------------------------------------------------------ */
/* Calculation                                                         */
/* ------------------------------------------------------------------ */

interface AttendanceSummary {
  payableDays: number;
  lopDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  /** Weekly-offs the register marked inside the period — printed separately from LOP/paid leave on statutory formats (e.g. Tamil Nadu Form-T). */
  weekOffDays: number;
  /** Festival/national holidays the register marked inside the period. */
  fhNhDays: number;
  overtimeMinutes: number;
  notMarkedDays: number;
  hasAttendance: boolean;
}

/**
 * What the register says about one employee for the period.
 *
 * Leave is split into paid and unpaid by asking the leave type, because the
 * register records only that the day was leave — whether it costs the employee
 * anything is the policy's business, and payroll is where the two meet.
 */
async function attendanceSummary(
  tenantId: string,
  employeeId: string,
  periodStart: string,
  periodEnd: string,
  conn: DbLike,
): Promise<AttendanceSummary> {
  const rows = await conn
    .select({
      status: attendance.status,
      payableDays: attendance.payableDays,
      overtimeMinutes: attendance.overtimeMinutes,
      attendanceDate: attendance.attendanceDate,
    })
    .from(attendance)
    .where(
      and(
        eq(attendance.tenantId, tenantId),
        eq(attendance.employeeId, employeeId),
        gte(attendance.attendanceDate, periodStart),
        lte(attendance.attendanceDate, periodEnd),
        isNull(attendance.deletedAt),
      ),
    );

  // Which leave days were paid, resolved from the approved requests that
  // produced them rather than guessed from the attendance status.
  const paidLeaveDates = new Set<string>();
  const unpaidLeaveDates = new Set<string>();
  const leaveDays = await conn
    .select({ leaveDate: leaveRequestDays.leaveDate, days: leaveRequestDays.days, isPaid: leaveTypes.isPaid })
    .from(leaveRequestDays)
    .innerJoin(leaveRequests, eq(leaveRequests.id, leaveRequestDays.leaveRequestId))
    .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
    .where(
      and(
        eq(leaveRequestDays.tenantId, tenantId),
        eq(leaveRequests.employeeId, employeeId),
        eq(leaveRequests.status, 'APPROVED'),
        isNull(leaveRequests.deletedAt),
        gte(leaveRequestDays.leaveDate, periodStart),
        lte(leaveRequestDays.leaveDate, periodEnd),
      ),
    );

  let paidLeaveDaysCount = 0;
  let unpaidLeaveDaysCount = 0;
  for (const day of leaveDays) {
    const value = num(day.days);
    if (value <= 0) continue;
    if (day.isPaid) {
      paidLeaveDates.add(day.leaveDate);
      paidLeaveDaysCount = round2(paidLeaveDaysCount + value);
    } else {
      unpaidLeaveDates.add(day.leaveDate);
      unpaidLeaveDaysCount = round2(unpaidLeaveDaysCount + value);
    }
  }

  let payableDays = 0;
  let lopDays = 0;
  let weekOffDays = 0;
  let fhNhDays = 0;
  let overtimeMinutes = 0;
  let notMarkedDays = 0;

  for (const row of rows) {
    const payable = num(row.payableDays);
    overtimeMinutes += row.overtimeMinutes;

    if (row.status === 'WEEKLY_OFF') weekOffDays = round2(weekOffDays + 1);
    else if (row.status === 'HOLIDAY') fhNhDays = round2(fhNhDays + 1);

    if (row.status === 'NOT_MARKED') {
      notMarkedDays += 1;
      continue;
    }
    // Paid leave pays; the register records it as 0 payable because it is not
    // worked, so payroll adds it back here where the policy is known.
    if (row.status === 'ON_LEAVE' && paidLeaveDates.has(row.attendanceDate)) {
      payableDays = round2(payableDays + 1);
      continue;
    }
    payableDays = round2(payableDays + payable);
    if (row.status === 'ABSENT') lopDays = round2(lopDays + 1);
    else if (row.status === 'ON_LEAVE') lopDays = round2(lopDays + 1);
    else if (row.status === 'HALF_DAY') lopDays = round2(lopDays + 0.5);
  }

  return {
    payableDays,
    lopDays,
    paidLeaveDays: paidLeaveDaysCount,
    unpaidLeaveDays: unpaidLeaveDaysCount,
    weekOffDays,
    fhNhDays,
    overtimeMinutes,
    notMarkedDays,
    hasAttendance: rows.length > 0,
  };
}

export interface CalculateResult {
  run: typeof payrollRuns.$inferSelect;
  issues: PayrollValidationIssue[];
}

/**
 * Calculates the run.
 *
 * Existing payslips are deleted and rebuilt rather than patched — a
 * recalculation after a corrected attendance day has to be able to *remove* a
 * line, and a patch cannot. This is why recalculating is only allowed before
 * approval.
 */
export async function calculateRun(tenantId: string, runId: string, userId: string | null): Promise<CalculateResult> {
  return db.transaction(async (tx) => {
    const run = await getRun(tenantId, runId, tx);
    if (run.status !== 'DRAFT' && run.status !== 'CALCULATED') {
      throw new ConflictError(`${run.documentNumber} is ${run.status.toLowerCase()} and can no longer be recalculated.`);
    }

    const issues: PayrollValidationIssue[] = [];

    const [settingsRow] = await tx.select().from(payrollSettings).where(eq(payrollSettings.tenantId, tenantId)).limit(1);
    const lopBasis = settingsRow?.lopBasis ?? 'CALENDAR_DAYS';
    const netRounding = num(settingsRow?.netRounding ?? 1);
    if (!settingsRow) {
      issues.push({
        severity: 'WARNING',
        code: 'NO_PAYROLL_SETTINGS',
        message: 'Payroll settings have not been configured; the calendar-day basis has been assumed.',
      });
    }

    /*
     * The attendance period has to be closed before the run can be approved.
     * Reported rather than thrown, so a run can still be calculated to see what
     * it would pay while the register is being finished off.
     */
    const [periodLock] = await tx
      .select({ id: attendancePeriodLocks.id })
      .from(attendancePeriodLocks)
      .where(
        and(
          eq(attendancePeriodLocks.tenantId, tenantId),
          isNull(attendancePeriodLocks.unlockedAt),
          lte(attendancePeriodLocks.periodStart, run.periodStart),
          gte(attendancePeriodLocks.periodEnd, run.periodEnd),
        ),
      )
      .limit(1);
    if (!periodLock) {
      issues.push({
        severity: 'ERROR',
        code: 'ATTENDANCE_PERIOD_OPEN',
        message: `Attendance for ${run.periodStart} to ${run.periodEnd} is still open. Lock the period before approving this run.`,
      });
    }

    const statutory = await getStatutorySettings(tenantId, tx);
    const missing = await missingRates(tenantId, run.periodStart, tx);
    for (const type of missing) {
      issues.push({
        severity: 'ERROR',
        code: 'MISSING_STATUTORY_RATE',
        message: `${type} is switched on but no rate is effective for ${run.periodStart}. Enter the rate before approving this run.`,
      });
    }

    /*
     * Wiping first means a removed employee or a deleted component disappears
     * from the run rather than lingering from the previous calculation.
     *
     * The payslip numbers are carried across, though: a recalculation produces
     * the same document for the same person in the same month, and letting it
     * take a fresh number would burn the series every time a run is reopened.
     */
    const existingSlips = await tx
      .select({ id: payslips.id, employeeId: payslips.employeeId, documentNumber: payslips.documentNumber })
      .from(payslips)
      .where(eq(payslips.payrollRunId, runId));

    const numbersByEmployee = new Map<string, string>();
    for (const slip of existingSlips) {
      if (slip.documentNumber) numbersByEmployee.set(slip.employeeId, slip.documentNumber);
    }

    /*
     * Anything the previous calculation booked against this run is released
     * first: loan instalments it recovered, and reimbursement claims it paid.
     * Without this a recalculation would deduct a second instalment and pay a
     * claim twice.
     *
     * This has to happen *before* the payslips are deleted, because both point
     * at them — the loan repayment rows by foreign key, so the database would
     * refuse the delete outright.
     *
     * Loan balances are rebuilt from their repayment rows afterwards, which
     * makes deleting the rows the whole of the undo.
     */
    const releasedLoans = await tx
      .delete(loanRepayments)
      .where(and(eq(loanRepayments.tenantId, tenantId), eq(loanRepayments.payrollRunId, runId)))
      .returning({ loanId: loanRepayments.loanId });
    for (const loanId of new Set(releasedLoans.map((r) => r.loanId))) {
      await recomputeLoanBalance(tx, tenantId, loanId);
    }

    await tx
      .update(reimbursementClaims)
      .set({ status: 'APPROVED', paidInRunId: null, paidInPayslipId: null, updatedAt: new Date() })
      .where(and(eq(reimbursementClaims.tenantId, tenantId), eq(reimbursementClaims.paidInRunId, runId)));

    if (existingSlips.length > 0) {
      await tx.delete(payslipItems).where(
        inArray(payslipItems.payslipId, existingSlips.map((s) => s.id)),
      );
      await tx.delete(payslips).where(eq(payslips.payrollRunId, runId));
    }

    const staff = await tx
      .select({
        id: employees.id,
        employeeCode: employees.employeeCode,
        firstName: employees.firstName,
        lastName: employees.lastName,
        fatherName: employees.fatherName,
        joiningDate: employees.joiningDate,
        departmentName: departments.name,
        designationName: designations.name,
        pan: employees.panNumber,
        uan: employees.uanNumber,
        esiNumber: employees.esicNumber,
        behaviour: employmentStatuses.behaviour,
      })
      .from(employees)
      .leftJoin(employmentStatuses, eq(employmentStatuses.id, employees.employmentStatusId))
      .leftJoin(departments, eq(departments.id, employees.departmentId))
      .leftJoin(designations, eq(designations.id, employees.designationId))
      .where(and(eq(employees.tenantId, tenantId), isNull(employees.deletedAt)))
      .orderBy(asc(employees.employeeCode));

    const payable = staff.filter((s) => s.behaviour !== 'EXITED');
    if (payable.length === 0) throw new ConflictError('No payroll-eligible employees were found.');

    let totals = { gross: 0, deductions: 0, employer: 0, net: 0 };
    let processed = 0;

    for (const person of payable) {
      const structure = await getStructureOnDate(tenantId, person.id, run.periodEnd, tx);
      if (!structure) {
        issues.push({
          severity: 'ERROR',
          code: 'NO_SALARY_STRUCTURE',
          message: 'No salary structure is in force for this period, so no pay can be calculated.',
          employeeId: person.id,
          employeeCode: person.employeeCode,
        });
        continue;
      }

      const summary = await attendanceSummary(tenantId, person.id, run.periodStart, run.periodEnd, tx);
      if (!summary.hasAttendance) {
        issues.push({
          severity: 'ERROR',
          code: 'NO_ATTENDANCE',
          message: 'No attendance has been recorded for this period.',
          employeeId: person.id,
          employeeCode: person.employeeCode,
        });
        continue;
      }
      if (summary.notMarkedDays > 0) {
        issues.push({
          severity: 'ERROR',
          code: 'UNMARKED_ATTENDANCE',
          message: `${summary.notMarkedDays} day(s) are still not marked. They would pay nothing.`,
          employeeId: person.id,
          employeeCode: person.employeeCode,
        });
      }

      const payrollDays = await payrollDaysFor(tenantId, person.id, lopBasis, run.periodStart, run.periodEnd, tx);
      /*
       * Capped at 1: a month where somebody worked more days than the basis
       * divides by must not pay more than a full salary. Extra days are
       * overtime, which is claimed and approved separately.
       */
      const proRata = payrollDays > 0 ? Math.min(1, summary.payableDays / payrollDays) : 0;

      const items = await tx
        .select()
        .from(salaryStructureItems)
        .where(eq(salaryStructureItems.structureId, structure.id))
        .orderBy(asc(salaryStructureItems.displayOrder));

      /*
       * Lines are keyed by component and kind rather than appended to a list.
       *
       * A salary structure may carry a PF component that somebody typed an
       * amount into, and the statutory engine computes PF as well. Two lines
       * with the same code would violate the payslip's unique index — and,
       * worse, would double-deduct if the index did not catch it. Keying them
       * means the statutory figure replaces the typed one, and the replacement
       * is reported rather than done silently.
       */
      const lines = new Map<string, typeof payslipItems.$inferInsert>();
      const key = (code: string, kind: string) => `${code}|${kind}`;
      /* Collected as the lines are built, written once the payslip has an id. */
      const loanDeductions: { loan: typeof employeeLoans.$inferSelect; instalment: number; outstandingAfter: number }[] = [];
      let pfWages = 0;
      let esiWages = 0;

      for (const item of items) {
        // A STATUTORY line in a structure is a placeholder for the engine, not
        // an amount — `resolveStructureItems` leaves it at zero by design.
        if (item.calculationType === 'STATUTORY') continue;

        const full = num(item.amount);
        // A component that is not pro-rated on loss of pay pays in full however
        // few days were worked — fixed reimbursements typically behave this way.
        const amount = item.proRataOnLop ? round2(full * proRata) : full;
        const kind = item.isEmployerContribution
          ? 'EMPLOYER_CONTRIBUTION'
          : item.componentType === 'EARNING'
            ? 'EARNING'
            : 'DEDUCTION';

        if (kind === 'EARNING') {
          if (item.partOfPfWages) pfWages = round2(pfWages + amount);
          if (item.partOfEsiWages) esiWages = round2(esiWages + amount);
        }

        lines.set(key(item.componentCode, kind), {
          tenantId,
          payslipId: '',
          componentCode: item.componentCode,
          componentName: item.componentName,
          kind,
          fullAmount: String(full),
          amount: String(amount),
          calculationNote: item.proRataOnLop ? `Pro-rated for ${summary.payableDays} of ${payrollDays} days` : 'Not pro-rated',
          displayOrder: item.displayOrder,
        });
      }

      /** Running earnings, needed before the statutory lines can be computed. */
      const earningsSoFar = () =>
        round2([...lines.values()].filter((l) => l.kind === 'EARNING').reduce((sum, l) => sum + num(l.amount), 0));

      /** Adds a statutory line, replacing a typed one of the same name if present. */
      const putStatutory = (line: typeof payslipItems.$inferInsert) => {
        const k = key(line.componentCode!, line.kind!);
        if (lines.has(k)) {
          issues.push({
            severity: 'WARNING',
            code: 'STATUTORY_OVERRIDES_COMPONENT',
            message: `The salary structure carries a "${line.componentCode}" component, which the statutory engine also computes. The computed figure has been used.`,
            employeeId: person.id,
            employeeCode: person.employeeCode,
          });
        }
        lines.set(k, line);
      };

      let gross = earningsSoFar();

      /* ---- approved overtime, at the rate frozen onto the claim ---- */
      const claims = await tx
        .select({
          approvedMinutes: overtimeClaims.approvedMinutes,
          rateBasis: overtimeClaims.rateBasis,
          rateMultiplier: overtimeClaims.rateMultiplier,
          rateFlatPerHour: overtimeClaims.rateFlatPerHour,
        })
        .from(overtimeClaims)
        .where(
          and(
            eq(overtimeClaims.tenantId, tenantId),
            eq(overtimeClaims.employeeId, person.id),
            eq(overtimeClaims.status, 'APPROVED'),
            isNull(overtimeClaims.deletedAt),
            gte(overtimeClaims.overtimeDate, run.periodStart),
            lte(overtimeClaims.overtimeDate, run.periodEnd),
          ),
        );

      if (claims.length > 0) {
        // The hourly rate is the full monthly gross over the month's hours, not
        // the pro-rated figure: overtime is paid at the employee's rate, not at
        // a rate reduced because they were absent on another day.
        const fullGross = items
          .filter((i) => i.componentType === 'EARNING' && !i.isEmployerContribution)
          .reduce((sum, i) => sum + num(i.amount), 0);
        const hourlyRate = payrollDays > 0 ? fullGross / payrollDays / 8 : 0;

        let overtimeAmount = 0;
        let overtimeMinutes = 0;
        for (const claim of claims) {
          const minutes = claim.approvedMinutes ?? 0;
          overtimeMinutes += minutes;
          const hours = minutes / 60;
          overtimeAmount +=
            claim.rateBasis === 'FLAT_PER_HOUR'
              ? hours * num(claim.rateFlatPerHour)
              : hours * hourlyRate * num(claim.rateMultiplier);
        }
        overtimeAmount = round2(overtimeAmount);
        if (overtimeAmount > 0) {
          gross = round2(gross + overtimeAmount);
          lines.set(key('OVERTIME', 'EARNING'), {
            tenantId,
            payslipId: '',
            componentCode: 'OVERTIME',
            componentName: 'Overtime',
            kind: 'EARNING',
            fullAmount: String(overtimeAmount),
            amount: String(overtimeAmount),
            calculationNote: `${overtimeMinutes} approved minutes across ${claims.length} claim(s)`,
            displayOrder: 900,
          });
        }
      }

      /* ---- approved reimbursements, paid through this run (§41) ---- */
      const reimbursements = await reimbursementsDueForPeriod(tenantId, person.id, run.periodEnd, tx);
      for (const claim of reimbursements) {
        const amount = round2(num(claim.approvedAmount));
        if (amount <= 0) continue;
        // A reimbursement is not salary: it is never pro-rated for loss of pay,
        // and it does not count toward PF or ESI wages.
        lines.set(key(`REIM-${claim.documentNumber}`, 'EARNING'), {
          tenantId,
          payslipId: '',
          componentCode: `REIM-${claim.documentNumber}`,
          componentName: `Reimbursement — ${claim.category}`,
          kind: 'EARNING',
          fullAmount: String(amount),
          amount: String(amount),
          calculationNote: `${claim.documentNumber} approved ${amount.toFixed(2)}${claim.isTaxable ? ' (taxable)' : ' (not taxable)'}`,
          displayOrder: 800,
        });
      }

      /* ---- statutory, from the rates effective for the period ---- */
      const state = statutory.defaultStateCode;

      if (statutory.pfEnabled) {
        const rate = await getRateOnDate(tenantId, 'PF', run.periodStart, null, tx);
        if (rate) {
          const pf = calculatePf(rate, pfWages);
          putStatutory(statutoryLine(tenantId, 'PF-EE', 'Provident Fund', 'DEDUCTION', pf.employeeAmount, pf.note, 910));
          if (pf.employerAmount > 0) {
            putStatutory(statutoryLine(tenantId, 'PF-ER', 'Provident Fund (Employer)', 'EMPLOYER_CONTRIBUTION', pf.employerAmount, pf.note, 911));
          }
        }
      }

      if (statutory.esiEnabled) {
        const rate = await getRateOnDate(tenantId, 'ESI', run.periodStart, null, tx);
        if (rate) {
          const esi = calculateEsi(rate, esiWages, gross);
          if (esi.employeeAmount > 0 || esi.employerAmount > 0) {
            putStatutory(statutoryLine(tenantId, 'ESI-EE', 'ESI', 'DEDUCTION', esi.employeeAmount, esi.note, 920));
            if (esi.employerAmount > 0) {
              putStatutory(statutoryLine(tenantId, 'ESI-ER', 'ESI (Employer)', 'EMPLOYER_CONTRIBUTION', esi.employerAmount, esi.note, 921));
            }
          }
        }
      }

      if (statutory.ptEnabled) {
        const rate = await getRateOnDate(tenantId, 'PT', run.periodStart, state, tx);
        if (rate) {
          const pt = calculatePt(rate, gross, run.month);
          if (pt.employeeAmount > 0) {
            putStatutory(statutoryLine(tenantId, 'PT', 'Professional Tax', 'DEDUCTION', pt.employeeAmount, pt.note, 930));
          }
        }
      }

      if (statutory.tdsEnabled) {
        const rate = await getRateOnDate(tenantId, 'TDS', run.periodStart, null, tx);
        if (rate) {
          const tds = calculateTds(rate, gross);
          if (tds.employeeAmount > 0) {
            putStatutory(statutoryLine(tenantId, 'TDS', 'Income Tax (TDS)', 'DEDUCTION', tds.employeeAmount, tds.note, 940));
          }
        }
      }

      if (statutory.lwfEnabled) {
        const rate = await getRateOnDate(tenantId, 'LWF', run.periodStart, state, tx);
        if (rate) {
          const lwf = calculateLwf(rate, gross, run.month);
          if (lwf.employeeAmount > 0) {
            putStatutory(statutoryLine(tenantId, 'LWF', 'Labour Welfare Fund', 'DEDUCTION', lwf.employeeAmount, lwf.note, 950));
          }
        }
      }

      /* ---- loan instalments (§40) ---- */
      const dueLoans = await loansDueForPeriod(tenantId, person.id, run.year, run.month, tx);
      for (const loan of dueLoans) {
        const outstanding = round2(num(loan.outstandingPrincipal));
        if (outstanding <= 0) continue;

        // The last instalment is whatever is left, so a schedule that rounds
        // across its term cannot leave a few paise owing for ever.
        const instalment = Math.min(round2(num(loan.emiAmount)), outstanding);
        if (instalment <= 0) continue;

        lines.set(key(`LOAN-${loan.documentNumber}`, 'DEDUCTION'), {
          tenantId,
          payslipId: '',
          componentCode: `LOAN-${loan.documentNumber}`,
          componentName: loan.kind === 'SALARY_ADVANCE' ? 'Salary Advance Recovery' : 'Loan Instalment',
          kind: 'DEDUCTION',
          fullAmount: String(instalment),
          amount: String(instalment),
          calculationNote:
            instalment < num(loan.emiAmount)
              ? `Final instalment of ${loan.documentNumber} — ${instalment.toFixed(2)} was all that remained`
              : `${loan.documentNumber} instalment ${instalment.toFixed(2)}, ${round2(outstanding - instalment).toFixed(2)} outstanding after`,
          displayOrder: 960,
        });

        loanDeductions.push({ loan, instalment, outstandingAfter: round2(outstanding - instalment) });
      }

      /*
       * Totals are derived from the final set of lines, not accumulated as the
       * lines were built. A statutory line that replaced a typed one would
       * otherwise leave the replaced amount in the running total, and the
       * payslip would not reconcile with its own lines.
       *
       * Note that `gross` above — the figure ESI eligibility and the PT slab
       * were tested against — deliberately excludes reimbursements: money paid
       * back against a receipt is not wages, and counting it would push people
       * out of ESI and into higher professional tax bands for no reason.
       */
      const sumOf = (kind: string) =>
        round2([...lines.values()].filter((l) => l.kind === kind).reduce((sum, l) => sum + num(l.amount), 0));

      gross = sumOf('EARNING');
      const deductions = sumOf('DEDUCTION');
      const employer = sumOf('EMPLOYER_CONTRIBUTION');

      const netPay = roundToStep(gross - deductions, netRounding);
      if (netPay < 0) {
        issues.push({
          severity: 'WARNING',
          code: 'NEGATIVE_NET',
          message: `Deductions of ${deductions.toFixed(2)} exceed earnings of ${gross.toFixed(2)}; net pay is negative.`,
          employeeId: person.id,
          employeeCode: person.employeeCode,
        });
      }

      const [bank] = await tx
        .select({ bankName: employeeBankAccounts.bankName, accountNumber: employeeBankAccounts.accountNumber, ifsc: employeeBankAccounts.ifsc })
        .from(employeeBankAccounts)
        .where(and(eq(employeeBankAccounts.tenantId, tenantId), eq(employeeBankAccounts.employeeId, person.id), isNull(employeeBankAccounts.deletedAt)))
        .limit(1);
      if (!bank) {
        issues.push({
          severity: 'WARNING',
          code: 'NO_BANK_ACCOUNT',
          message: 'No bank account on record, so this employee cannot be included in the payment advice.',
          employeeId: person.id,
          employeeCode: person.employeeCode,
        });
      }

      const [slip] = await tx
        .insert(payslips)
        .values({
          tenantId,
          payrollRunId: runId,
          employeeId: person.id,
          documentNumber: numbersByEmployee.get(person.id) ?? null,
          employeeCode: person.employeeCode,
          employeeName: [person.firstName, person.lastName].filter(Boolean).join(' '),
          fatherName: person.fatherName ?? null,
          designation: person.designationName ?? null,
          department: person.departmentName ?? null,
          joiningDate: person.joiningDate ?? null,
          bankName: bank?.bankName ?? null,
          bankAccountNumber: bank?.accountNumber ?? null,
          bankIfsc: bank?.ifsc ?? null,
          pan: person.pan ?? null,
          uan: person.uan ?? null,
          esiNumber: person.esiNumber ?? null,
          salaryStructureId: structure.id,
          payrollDays: String(payrollDays),
          payableDays: String(summary.payableDays),
          lopDays: String(summary.lopDays),
          paidLeaveDays: String(summary.paidLeaveDays),
          unpaidLeaveDays: String(summary.unpaidLeaveDays),
          weekOffDays: String(summary.weekOffDays),
          fhNhDays: String(summary.fhNhDays),
          overtimeMinutes: summary.overtimeMinutes,
          grossEarnings: String(gross),
          totalDeductions: String(deductions),
          employerContributions: String(employer),
          netPay: String(netPay),
          pfWages: String(pfWages),
          esiWages: String(esiWages),
        })
        .returning();

      await tx.insert(payslipItems).values([...lines.values()].map((line) => ({ ...line, payslipId: slip!.id })));

      /*
       * The loan and reimbursement bookkeeping happens here, once the payslip
       * exists to point at. Both are released and redone on a recalculation,
       * which is why neither nudges a running total.
       */
      for (const { loan, instalment, outstandingAfter } of loanDeductions) {
        await tx.insert(loanRepayments).values({
          tenantId,
          loanId: loan.id,
          source: 'PAYROLL',
          payrollRunId: runId,
          payslipId: slip!.id,
          repaymentDate: run.periodEnd,
          amount: String(instalment),
          principalComponent: String(instalment),
          interestComponent: '0',
          outstandingAfter: String(outstandingAfter),
          notes: `Recovered by ${run.documentNumber}`,
          createdBy: userId,
        });
        await recomputeLoanBalance(tx, tenantId, loan.id);
      }

      for (const claim of reimbursements) {
        if (num(claim.approvedAmount) <= 0) continue;
        await tx
          .update(reimbursementClaims)
          .set({ status: 'PAID', paidInRunId: runId, paidInPayslipId: slip!.id, updatedBy: userId, updatedAt: new Date() })
          .where(eq(reimbursementClaims.id, claim.id));
      }

      totals = {
        gross: round2(totals.gross + gross),
        deductions: round2(totals.deductions + deductions),
        employer: round2(totals.employer + employer),
        net: round2(totals.net + netPay),
      };
      processed += 1;
    }

    const [updated] = await tx
      .update(payrollRuns)
      .set({
        status: 'CALCULATED',
        lopBasis,
        payrollDays: null,
        employeeCount: processed,
        grossEarnings: String(totals.gross),
        totalDeductions: String(totals.deductions),
        employerContributions: String(totals.employer),
        netPayable: String(totals.net),
        validationIssues: issues,
        calculatedBy: userId,
        calculatedAt: new Date(),
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(payrollRuns.id, runId))
      .returning();

    return { run: updated!, issues };
  });
}

function statutoryLine(
  tenantId: string,
  code: string,
  name: string,
  kind: 'DEDUCTION' | 'EMPLOYER_CONTRIBUTION',
  amount: number,
  note: string,
  displayOrder: number,
): typeof payslipItems.$inferInsert {
  return {
    tenantId,
    payslipId: '',
    componentCode: code,
    componentName: name,
    kind,
    fullAmount: String(amount),
    amount: String(amount),
    isStatutory: true,
    calculationNote: note.slice(0, 300),
    displayOrder,
  };
}

function roundToStep(value: number, step: number): number {
  if (step <= 0) return round2(value);
  return Math.round(value / step) * step;
}

/* ------------------------------------------------------------------ */
/* Approval and payment                                                */
/* ------------------------------------------------------------------ */

/**
 * Approves a calculated run.
 *
 * Refused while validation reports an error. A warning is a judgement call the
 * approver makes; an error means a figure in the run is known to be wrong, and
 * approving it would be approving something nobody has actually checked.
 *
 * Payslip numbers are allocated here rather than at calculation, so a run that
 * is recalculated three times does not burn three series of numbers.
 */
export async function approveRun(tenantId: string, runId: string, remarks: string | null, userId: string | null) {
  return db.transaction(async (tx) => {
    const run = await getRun(tenantId, runId, tx);
    if (run.status !== 'CALCULATED' && run.status !== 'PENDING_APPROVAL') {
      throw new ConflictError(`${run.documentNumber} is ${run.status.toLowerCase()} and cannot be approved.`);
    }

    const errors = (run.validationIssues ?? []).filter((i) => i.severity === 'ERROR');
    if (errors.length > 0) {
      throw new ConflictError(
        `${errors.length} validation error(s) must be resolved before approval. First: ${errors[0]!.message}`,
      );
    }

    const slips = await tx
      .select({ id: payslips.id, documentNumber: payslips.documentNumber })
      .from(payslips)
      .where(eq(payslips.payrollRunId, runId))
      .orderBy(asc(payslips.employeeCode));
    if (slips.length === 0) throw new ConflictError('The run has no payslips. Calculate it first.');

    for (const slip of slips) {
      if (slip.documentNumber) continue;
      const documentNumber = await nextDocumentNumber(tx, tenantId, 'PAYSLIP');
      await tx.update(payslips).set({ documentNumber, updatedAt: new Date() }).where(eq(payslips.id, slip.id));
    }

    const [updated] = await tx
      .update(payrollRuns)
      .set({
        status: 'APPROVED',
        approvedBy: userId,
        approvedAt: new Date(),
        remarks: remarks ?? run.remarks,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(payrollRuns.id, runId))
      .returning();
    return updated!;
  });
}

/**
 * Reopens an approved run so it can be recalculated.
 *
 * Deliberately impossible once the run is PAID: money has left the building,
 * and the correction for that is an adjustment in a later period, not a rewrite
 * of this one. Also blocked once any payslip has been published: recalculating
 * deletes and rebuilds every payslip row from scratch (unpublished), which
 * would silently pull an already-visible payslip out from under an employee
 * — the correction for that belongs in a later period too, not a silent rewrite.
 */
export async function reopenRun(tenantId: string, runId: string, userId: string | null) {
  return db.transaction(async (tx) => {
    const run = await getRun(tenantId, runId, tx);
    if (run.status !== 'APPROVED' && run.status !== 'PENDING_APPROVAL') {
      throw new ConflictError(
        run.status === 'PAID'
          ? `${run.documentNumber} has been paid and cannot be reopened. Correct it in a later period.`
          : `${run.documentNumber} is ${run.status.toLowerCase()} and is not open to reopening.`,
      );
    }

    const [published] = await tx
      .select({ id: payslips.id })
      .from(payslips)
      .where(and(eq(payslips.payrollRunId, runId), eq(payslips.isPublished, true)))
      .limit(1);
    if (published) {
      throw new ConflictError(`${run.documentNumber}'s payslips have already been published and cannot be reopened. Correct it in a later period.`);
    }

    const [updated] = await tx
      .update(payrollRuns)
      .set({ status: 'CALCULATED', approvedBy: null, approvedAt: null, updatedBy: userId, updatedAt: new Date() })
      .where(eq(payrollRuns.id, runId))
      .returning();
    return updated!;
  });
}

/**
 * Publishes an approved run's payslips to ESS — deliberately separate from
 * marking the run financially paid (`markRunPaid`, below): an employee's
 * payslip can be safely shown to them as soon as the numbers are approved,
 * without waiting on the actual bank settlement, which is a distinct event
 * that can trail approval by days.
 *
 * Idempotent — publishing an already-published run just republishes whatever
 * payslips have not yet been flagged, rather than erroring.
 */
export async function publishRun(tenantId: string, runId: string, userId: string | null) {
  return db.transaction(async (tx) => {
    const run = await getRun(tenantId, runId, tx);
    if (run.status !== 'APPROVED' && run.status !== 'PAID') {
      throw new ConflictError(`${run.documentNumber} must be approved before its payslips can be published.`);
    }

    const published = await tx
      .update(payslips)
      .set({ isPublished: true, publishedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(payslips.payrollRunId, runId), eq(payslips.isPublished, false)))
      .returning({ id: payslips.id });

    return { publishedCount: published.length, runId, updatedBy: userId };
  });
}

/** Marks an approved run as paid. There is no way back from here. */
export async function markRunPaid(tenantId: string, runId: string, userId: string | null) {
  return db.transaction(async (tx) => {
    const run = await getRun(tenantId, runId, tx);
    if (run.status !== 'APPROVED') {
      throw new ConflictError(`${run.documentNumber} must be approved before it can be marked paid.`);
    }

    await tx
      .update(payslips)
      .set({ isPublished: true, publishedAt: new Date(), updatedAt: new Date() })
      .where(eq(payslips.payrollRunId, runId));

    const [updated] = await tx
      .update(payrollRuns)
      .set({ status: 'PAID', paidBy: userId, paidAt: new Date(), updatedBy: userId, updatedAt: new Date() })
      .where(eq(payrollRuns.id, runId))
      .returning();
    return updated!;
  });
}

export async function cancelRun(tenantId: string, runId: string, userId: string | null) {
  const run = await getRun(tenantId, runId);
  if (run.status === 'PAID') throw new ConflictError(`${run.documentNumber} has been paid and cannot be cancelled.`);

  const [updated] = await db
    .update(payrollRuns)
    .set({ status: 'CANCELLED', updatedBy: userId, updatedAt: new Date() })
    .where(and(eq(payrollRuns.tenantId, tenantId), eq(payrollRuns.id, runId)))
    .returning();
  return updated!;
}

/* ------------------------------------------------------------------ */
/* Payslips                                                            */
/* ------------------------------------------------------------------ */

export async function listPayslips(tenantId: string, runId: string) {
  return db
    .select()
    .from(payslips)
    .where(and(eq(payslips.tenantId, tenantId), eq(payslips.payrollRunId, runId)))
    .orderBy(asc(payslips.employeeCode));
}

export async function getPayslip(tenantId: string, id: string) {
  const [slip] = await db
    .select()
    .from(payslips)
    .where(and(eq(payslips.tenantId, tenantId), eq(payslips.id, id)))
    .limit(1);
  if (!slip) throw new NotFoundError('Payslip');

  const items = await db
    .select()
    .from(payslipItems)
    .where(eq(payslipItems.payslipId, id))
    .orderBy(asc(payslipItems.displayOrder));

  return { ...slip, items };
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * A payslip with the period it belongs to, for printing (§30).
 *
 * The run is joined only for the period — every figure still comes from the
 * payslip's own snapshot, so a reprint two years later prints what was issued
 * rather than what today's components and rates would produce.
 */
export async function getPayslipForPrint(tenantId: string, id: string) {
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
    .where(and(eq(payslips.tenantId, tenantId), eq(payslips.id, id)))
    .limit(1);
  if (!row) throw new NotFoundError('Payslip');

  const items = await db
    .select()
    .from(payslipItems)
    .where(eq(payslipItems.payslipId, id))
    .orderBy(asc(payslipItems.displayOrder));

  return {
    ...row.slip,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
    periodLabel: `${MONTH_NAMES[row.month - 1] ?? row.month} ${row.year}`,
    items,
  };
}

/** An employee's own payslips, newest first — what employee self-service reads. */
export async function listPayslipsForEmployee(tenantId: string, employeeId: string) {
  return db
    .select({
      id: payslips.id,
      documentNumber: payslips.documentNumber,
      year: payrollRuns.year,
      month: payrollRuns.month,
      grossEarnings: payslips.grossEarnings,
      totalDeductions: payslips.totalDeductions,
      netPay: payslips.netPay,
      payableDays: payslips.payableDays,
      isPublished: payslips.isPublished,
      publishedAt: payslips.publishedAt,
    })
    .from(payslips)
    .innerJoin(payrollRuns, eq(payrollRuns.id, payslips.payrollRunId))
    .where(
      and(
        eq(payslips.tenantId, tenantId),
        eq(payslips.employeeId, employeeId),
        // Unpublished payslips belong to a run that is still being worked on.
        eq(payslips.isPublished, true),
      ),
    )
    .orderBy(desc(payrollRuns.year), desc(payrollRuns.month));
}
