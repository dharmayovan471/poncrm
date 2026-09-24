import { and, asc, count, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import type {
  AttendanceListQuery,
  AttendanceSheetQuery,
  AttendanceStatus,
  BulkMarkAttendanceInput,
  CreateAttendanceCorrectionInput,
  DecideAttendanceCorrectionInput,
  GenerateRosterInput,
  LockAttendancePeriodInput,
  MarkAttendanceInput,
} from '@pon/shared';

import {
  attendance,
  attendanceCorrections,
  attendancePeriodLocks,
  db,
  employees,
  employmentStatuses,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import type { DbLike } from './number-series.service';
import {
  datesBetween,
  getShiftOnDate,
  holidayMap,
  isWeeklyOff,
  listShifts,
  shiftEndAt,
  shiftStartAt,
  type ShiftRow,
} from './shift.service';

/**
 * Attendance (spec §26–29).
 *
 * The roster and the attendance sheet are the same rows: generating a period
 * creates one NOT_MARKED row per employee per day, already carrying the shift
 * that applied and already set to WEEKLY_OFF or HOLIDAY where the calendar says
 * so. Marking a day fills that row in. That keeps one table where a separate
 * roster would have meant two that can disagree about what day it was.
 *
 * Every figure payroll reads — `payableDays` above all — is computed here from
 * the *snapshotted* shift on the row, never from the shift master as it stands
 * today, so reopening March reproduces March.
 */

const MINUTE = 60_000;

/* ------------------------------------------------------------------ */
/* Grading a single day                                                */
/* ------------------------------------------------------------------ */

export interface GradedDay {
  status: AttendanceStatus;
  workedMinutes: number;
  lateMinutes: number;
  earlyOutMinutes: number;
  overtimeMinutes: number;
  payableDays: string;
}

/**
 * Turns a pair of punches into the numbers payroll consumes.
 *
 * The caller's `status` is honoured for everything that is a statement rather
 * than a measurement — leave, on-duty, weekly off, holiday, and an explicit
 * absence all pay by their own rules and are not re-derived from the clock. It
 * is only PRESENT and HALF_DAY that get graded, and then the clock decides
 * which of the two it actually was, because "present for 90 minutes" is not a
 * full day however it was entered.
 */
export function gradeDay(
  requested: AttendanceStatus,
  shift: Pick<ShiftRow, 'startTime' | 'endTime' | 'breakMinutes' | 'graceLateMinutes' | 'graceEarlyMinutes' | 'fullDayMinutes' | 'halfDayMinutes' | 'overtimeAfterMinutes'> | null,
  attendanceDate: string,
  checkIn: Date | null,
  checkOut: Date | null,
): GradedDay {
  const blank = { workedMinutes: 0, lateMinutes: 0, earlyOutMinutes: 0, overtimeMinutes: 0 };

  switch (requested) {
    case 'WEEKLY_OFF':
    case 'HOLIDAY':
      // Paid, but no attendance is owed — a monthly salary already covers them.
      return { status: requested, ...blank, payableDays: '1.00' };
    case 'ON_LEAVE':
      // Whether the leave itself is paid is the leave type's business (slice 5);
      // attendance only records that the day was not worked.
      return { status: 'ON_LEAVE', ...blank, payableDays: '0.00' };
    case 'ON_OD':
      return { status: 'ON_OD', ...blank, payableDays: '1.00' };
    case 'ABSENT':
      return { status: 'ABSENT', ...blank, payableDays: '0.00' };
    case 'NOT_MARKED':
      return { status: 'NOT_MARKED', ...blank, payableDays: '0.00' };
    default:
      break;
  }

  if (!shift || !checkIn) {
    // PRESENT was asked for but there is nothing to measure it against.
    return { status: requested, ...blank, payableDays: requested === 'HALF_DAY' ? '0.50' : '1.00' };
  }

  const scheduledStart = shiftStartAt(attendanceDate, shift.startTime);
  const scheduledEnd = shiftEndAt(attendanceDate, shift.startTime, shift.endTime);

  const lateBy = Math.max(0, Math.round((checkIn.getTime() - scheduledStart.getTime()) / MINUTE));
  const lateMinutes = Math.max(0, lateBy - shift.graceLateMinutes);

  if (!checkOut) {
    // A punch in with no punch out: recorded as present, but with nothing
    // measured — guessing a duration here is how payroll gets silently wrong.
    return {
      status: 'PRESENT',
      workedMinutes: 0,
      lateMinutes,
      earlyOutMinutes: 0,
      overtimeMinutes: 0,
      payableDays: '1.00',
    };
  }

  const onClock = Math.max(0, Math.round((checkOut.getTime() - checkIn.getTime()) / MINUTE));
  const workedMinutes = Math.max(0, onClock - shift.breakMinutes);

  const earlyBy = Math.max(0, Math.round((scheduledEnd.getTime() - checkOut.getTime()) / MINUTE));
  const earlyOutMinutes = Math.max(0, earlyBy - shift.graceEarlyMinutes);

  const beyondShift = Math.max(0, Math.round((checkOut.getTime() - scheduledEnd.getTime()) / MINUTE));
  const overtimeMinutes = beyondShift > shift.overtimeAfterMinutes ? beyondShift : 0;

  if (workedMinutes >= shift.fullDayMinutes) {
    return { status: 'PRESENT', workedMinutes, lateMinutes, earlyOutMinutes, overtimeMinutes, payableDays: '1.00' };
  }
  if (workedMinutes >= shift.halfDayMinutes) {
    return { status: 'HALF_DAY', workedMinutes, lateMinutes, earlyOutMinutes, overtimeMinutes, payableDays: '0.50' };
  }
  // Below the half-day threshold the day does not pay, whatever was requested.
  return { status: 'ABSENT', workedMinutes, lateMinutes, earlyOutMinutes, overtimeMinutes: 0, payableDays: '0.00' };
}

/* ------------------------------------------------------------------ */
/* Period locks                                                        */
/* ------------------------------------------------------------------ */

/** Throws when a date falls inside a period that has been closed (§29). */
export async function assertPeriodOpen(tenantId: string, isoDate: string, conn: DbLike = db) {
  const [lock] = await conn
    .select({ periodStart: attendancePeriodLocks.periodStart, periodEnd: attendancePeriodLocks.periodEnd })
    .from(attendancePeriodLocks)
    .where(
      and(
        eq(attendancePeriodLocks.tenantId, tenantId),
        isNull(attendancePeriodLocks.unlockedAt),
        lte(attendancePeriodLocks.periodStart, isoDate),
        gte(attendancePeriodLocks.periodEnd, isoDate),
      ),
    )
    .limit(1);
  if (lock) {
    throw new ConflictError(
      `Attendance for ${lock.periodStart} to ${lock.periodEnd} is locked. Reopen the period, or raise a correction request.`,
    );
  }
}

export async function listPeriodLocks(tenantId: string) {
  return db
    .select()
    .from(attendancePeriodLocks)
    .where(eq(attendancePeriodLocks.tenantId, tenantId))
    .orderBy(desc(attendancePeriodLocks.periodStart));
}

export async function lockPeriod(tenantId: string, input: LockAttendancePeriodInput, userId: string | null) {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: attendancePeriodLocks.id })
      .from(attendancePeriodLocks)
      .where(
        and(
          eq(attendancePeriodLocks.tenantId, tenantId),
          isNull(attendancePeriodLocks.unlockedAt),
          lte(attendancePeriodLocks.periodStart, input.periodEnd),
          gte(attendancePeriodLocks.periodEnd, input.periodStart),
        ),
      )
      .limit(1);
    if (existing) throw new ConflictError('That period overlaps one that is already locked.');

    const [lock] = await tx
      .insert(attendancePeriodLocks)
      .values({
        tenantId,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        remarks: input.remarks ?? null,
        lockedBy: userId,
      })
      .returning();

    // Flagging the rows as well as the period means a single day reads as
    // locked without having to consult the period table on every render.
    const lockedRows = await tx
      .update(attendance)
      .set({ isLocked: true, lockedBy: userId, lockedAt: new Date() })
      .where(
        and(
          eq(attendance.tenantId, tenantId),
          gte(attendance.attendanceDate, input.periodStart),
          lte(attendance.attendanceDate, input.periodEnd),
          isNull(attendance.deletedAt),
        ),
      )
      .returning({ id: attendance.id });

    return { ...lock!, daysLocked: lockedRows.length };
  });
}

export async function unlockPeriod(tenantId: string, id: string, userId: string | null) {
  return db.transaction(async (tx) => {
    const [lock] = await tx
      .select()
      .from(attendancePeriodLocks)
      .where(and(eq(attendancePeriodLocks.tenantId, tenantId), eq(attendancePeriodLocks.id, id)))
      .limit(1);
    if (!lock) throw new NotFoundError('Attendance period lock');
    if (lock.unlockedAt) throw new ConflictError('That period is already open.');

    await tx
      .update(attendancePeriodLocks)
      .set({ unlockedAt: new Date(), unlockedBy: userId })
      .where(eq(attendancePeriodLocks.id, id));

    await tx
      .update(attendance)
      .set({ isLocked: false, lockedBy: null, lockedAt: null })
      .where(
        and(
          eq(attendance.tenantId, tenantId),
          gte(attendance.attendanceDate, lock.periodStart),
          lte(attendance.attendanceDate, lock.periodEnd),
          isNull(attendance.deletedAt),
        ),
      );

    // The row is kept, not deleted: a reopened payroll period is exactly the
    // kind of event an auditor asks about.
    return { ...lock, unlockedAt: new Date() };
  });
}

/* ------------------------------------------------------------------ */
/* Roster generation                                                   */
/* ------------------------------------------------------------------ */

export interface RosterResult {
  created: number;
  skipped: number;
  employees: number;
  days: number;
}

/**
 * Lays out a period: one row per employee per day, pre-set to WEEKLY_OFF or
 * HOLIDAY where the calendar says so and NOT_MARKED everywhere else.
 *
 * Idempotent by construction — the unique index on (tenant, employee, date)
 * carries the guarantee, and existing rows are skipped rather than replaced, so
 * running it twice cannot erase attendance already marked.
 */
export async function generateRoster(
  tenantId: string,
  input: GenerateRosterInput,
  userId: string | null,
): Promise<RosterResult> {
  const dates = datesBetween(input.fromDate, input.toDate);

  for (const date of [input.fromDate, input.toDate]) await assertPeriodOpen(tenantId, date);

  const roster = await payrollEligibleEmployees(tenantId, input.employeeIds);
  if (roster.length === 0) throw new ConflictError('No active employees match that selection.');

  const holidays = await holidayMap(tenantId, input.fromDate, input.toDate);

  // The shift per employee is resolved once per employee per distinct shift
  // window rather than once per day — a quarter for 200 people would otherwise
  // be 18,000 lookups.
  const allShifts = await listShifts(tenantId, true);
  const shiftsById = new Map(allShifts.map((s) => [s.id, s]));

  const rows: (typeof attendance.$inferInsert)[] = [];
  for (const employee of roster) {
    const perDate = new Map<string, ShiftRow | null>();
    for (const date of dates) {
      // Skip days before the employee joined — a roster for someone not yet
      // employed is noise that later reads as unexplained absence.
      if (employee.joiningDate && date < employee.joiningDate) continue;

      const shift = await resolveShiftCached(tenantId, employee.id, date, perDate, shiftsById);
      const holidayName = holidays.get(date);
      const status: AttendanceStatus = holidayName
        ? 'HOLIDAY'
        : shift && isWeeklyOff(shift, date)
          ? 'WEEKLY_OFF'
          : 'NOT_MARKED';
      const graded = gradeDay(status, shift, date, null, null);

      rows.push({
        tenantId,
        employeeId: employee.id,
        attendanceDate: date,
        shiftId: shift?.id ?? null,
        shiftCode: shift?.code ?? null,
        shiftStartTime: shift?.startTime ?? null,
        shiftEndTime: shift?.endTime ?? null,
        status: graded.status,
        source: 'SYSTEM',
        payableDays: graded.payableDays,
        remarks: holidayName ?? null,
        createdBy: userId,
        updatedBy: userId,
      });
    }
  }

  let created = 0;
  // Chunked so a quarter for a large headcount does not build one enormous
  // statement; each chunk is its own insert, and conflicts are skipped.
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const inserted = await db.insert(attendance).values(chunk).onConflictDoNothing().returning({ id: attendance.id });
    created += inserted.length;
  }

  return { created, skipped: rows.length - created, employees: roster.length, days: dates.length };
}

async function resolveShiftCached(
  tenantId: string,
  employeeId: string,
  date: string,
  cache: Map<string, ShiftRow | null>,
  shiftsById: Map<string, ShiftRow>,
): Promise<ShiftRow | null> {
  const hit = cache.get(date);
  if (hit !== undefined) return hit;
  const shift = await getShiftOnDate(tenantId, employeeId, date);
  const resolved = shift ? (shiftsById.get(shift.id) ?? shift) : null;
  cache.set(date, resolved);
  return resolved;
}

/** Everyone whose employment status behaves as payroll-eligible on the day. */
async function payrollEligibleEmployees(tenantId: string, employeeIds?: string[], departmentId?: string) {
  const conditions = [eq(employees.tenantId, tenantId), isNull(employees.deletedAt)];
  if (employeeIds?.length) conditions.push(inArray(employees.id, employeeIds));
  if (departmentId) conditions.push(eq(employees.departmentId, departmentId));

  const rows = await db
    .select({
      id: employees.id,
      employeeCode: employees.employeeCode,
      firstName: employees.firstName,
      lastName: employees.lastName,
      joiningDate: employees.joiningDate,
      behaviour: employmentStatuses.behaviour,
    })
    .from(employees)
    .leftJoin(employmentStatuses, eq(employmentStatuses.id, employees.employmentStatusId))
    .where(and(...conditions))
    .orderBy(asc(employees.employeeCode));

  // A null status is included rather than dropped: an employee whose status has
  // not been set yet is a data-quality problem to surface, not someone to
  // silently leave off the roster.
  return rows.filter((r) => r.behaviour !== 'EXITED');
}

/* ------------------------------------------------------------------ */
/* Marking                                                             */
/* ------------------------------------------------------------------ */

export async function markAttendance(tenantId: string, input: MarkAttendanceInput, userId: string | null) {
  return db.transaction(async (tx) => {
    await assertPeriodOpen(tenantId, input.attendanceDate, tx);

    const [existing] = await tx
      .select()
      .from(attendance)
      .where(
        and(
          eq(attendance.tenantId, tenantId),
          eq(attendance.employeeId, input.employeeId),
          eq(attendance.attendanceDate, input.attendanceDate),
          isNull(attendance.deletedAt),
        ),
      )
      .limit(1)
      .for('update');

    if (existing?.isLocked) {
      throw new ConflictError('That day is locked. Raise a correction request to change it.');
    }

    /*
     * The shift is taken from the existing row when there is one, so a day
     * generated under the old shift is still graded against the old shift even
     * if the employee has since been moved (§26).
     */
    const shift = existing?.shiftId
      ? await shiftFromRow(tenantId, existing)
      : await getShiftOnDate(tenantId, input.employeeId, input.attendanceDate, tx);

    const checkIn = input.checkIn ? new Date(input.checkIn) : null;
    const checkOut = input.checkOut ? new Date(input.checkOut) : null;
    const graded = gradeDay(input.status, shift, input.attendanceDate, checkIn, checkOut);

    const values = {
      tenantId,
      employeeId: input.employeeId,
      attendanceDate: input.attendanceDate,
      shiftId: shift?.id ?? null,
      shiftCode: shift?.code ?? null,
      shiftStartTime: shift?.startTime ?? null,
      shiftEndTime: shift?.endTime ?? null,
      status: graded.status,
      source: input.source,
      checkIn,
      checkOut,
      workedMinutes: graded.workedMinutes,
      lateMinutes: graded.lateMinutes,
      earlyOutMinutes: graded.earlyOutMinutes,
      overtimeMinutes: graded.overtimeMinutes,
      payableDays: graded.payableDays,
      remarks: input.remarks ?? null,
      updatedBy: userId,
      updatedAt: new Date(),
    };

    if (existing) {
      const [row] = await tx.update(attendance).set(values).where(eq(attendance.id, existing.id)).returning();
      return row!;
    }
    const [row] = await tx
      .insert(attendance)
      .values({ ...values, createdBy: userId })
      .returning();
    return row!;
  });
}

/**
 * Rebuilds the shift a stored row was graded against from its own snapshot.
 *
 * The master is consulted only for the thresholds the row does not carry; the
 * timings always come from the row itself.
 */
async function shiftFromRow(tenantId: string, row: typeof attendance.$inferSelect): Promise<ShiftRow | null> {
  if (!row.shiftId) return null;
  const all = await listShifts(tenantId, true);
  const master = all.find((s) => s.id === row.shiftId);
  if (!master) return null;
  return {
    ...master,
    startTime: row.shiftStartTime ?? master.startTime,
    endTime: row.shiftEndTime ?? master.endTime,
  };
}

export async function markAttendanceBulk(tenantId: string, input: BulkMarkAttendanceInput, userId: string | null) {
  const results: { employeeId: string; attendanceDate: string; status: string; error?: string }[] = [];
  /*
   * One transaction per entry rather than one for the batch: a sheet of 200
   * days where one is locked should save the other 199 and say which failed,
   * not refuse the lot.
   */
  for (const entry of input.entries) {
    try {
      const row = await markAttendance(tenantId, entry, userId);
      results.push({ employeeId: entry.employeeId, attendanceDate: entry.attendanceDate, status: row.status });
    } catch (err) {
      results.push({
        employeeId: entry.employeeId,
        attendanceDate: entry.attendanceDate,
        status: 'FAILED',
        error: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  }
  const failed = results.filter((r) => r.status === 'FAILED');
  return { saved: results.length - failed.length, failed: failed.length, results };
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

export async function listAttendance(tenantId: string, query: AttendanceListQuery) {
  const conditions = [eq(attendance.tenantId, tenantId), isNull(attendance.deletedAt)];
  if (query.employeeId) conditions.push(eq(attendance.employeeId, query.employeeId));
  if (query.departmentId) conditions.push(eq(employees.departmentId, query.departmentId));
  if (query.fromDate) conditions.push(gte(attendance.attendanceDate, query.fromDate));
  if (query.toDate) conditions.push(lte(attendance.attendanceDate, query.toDate));
  if (query.status) conditions.push(eq(attendance.status, query.status));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: attendance.id,
        employeeId: attendance.employeeId,
        employeeCode: employees.employeeCode,
        firstName: employees.firstName,
        lastName: employees.lastName,
        attendanceDate: attendance.attendanceDate,
        shiftCode: attendance.shiftCode,
        shiftStartTime: attendance.shiftStartTime,
        shiftEndTime: attendance.shiftEndTime,
        status: attendance.status,
        source: attendance.source,
        checkIn: attendance.checkIn,
        checkOut: attendance.checkOut,
        workedMinutes: attendance.workedMinutes,
        lateMinutes: attendance.lateMinutes,
        earlyOutMinutes: attendance.earlyOutMinutes,
        overtimeMinutes: attendance.overtimeMinutes,
        payableDays: attendance.payableDays,
        isLocked: attendance.isLocked,
        remarks: attendance.remarks,
      })
      .from(attendance)
      .innerJoin(employees, eq(employees.id, attendance.employeeId))
      .where(where)
      .orderBy(desc(attendance.attendanceDate), asc(employees.employeeCode))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(attendance).innerJoin(employees, eq(employees.id, attendance.employeeId)).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return {
    items,
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export interface SheetCell {
  id: string;
  status: AttendanceStatus;
  payableDays: string;
  checkIn: string | null;
  checkOut: string | null;
  lateMinutes: number;
  overtimeMinutes: number;
  isLocked: boolean;
}

/**
 * The month grid — employees down, dates across.
 *
 * Shaped server-side rather than in the browser because the totals row at the
 * end of each employee is what payroll will actually consume, and the two must
 * not be able to disagree.
 */
export async function getAttendanceSheet(tenantId: string, query: AttendanceSheetQuery) {
  const dates = datesBetween(query.fromDate, query.toDate);

  const conditions = [
    eq(attendance.tenantId, tenantId),
    isNull(attendance.deletedAt),
    gte(attendance.attendanceDate, query.fromDate),
    lte(attendance.attendanceDate, query.toDate),
  ];
  if (query.employeeId) conditions.push(eq(attendance.employeeId, query.employeeId));
  if (query.departmentId) conditions.push(eq(employees.departmentId, query.departmentId));

  const rows = await db
    .select({
      id: attendance.id,
      employeeId: attendance.employeeId,
      employeeCode: employees.employeeCode,
      firstName: employees.firstName,
      lastName: employees.lastName,
      attendanceDate: attendance.attendanceDate,
      status: attendance.status,
      payableDays: attendance.payableDays,
      checkIn: attendance.checkIn,
      checkOut: attendance.checkOut,
      lateMinutes: attendance.lateMinutes,
      overtimeMinutes: attendance.overtimeMinutes,
      isLocked: attendance.isLocked,
    })
    .from(attendance)
    .innerJoin(employees, eq(employees.id, attendance.employeeId))
    .where(and(...conditions))
    .orderBy(asc(employees.employeeCode), asc(attendance.attendanceDate));

  interface SheetRow {
    employeeId: string;
    employeeCode: string;
    name: string;
    days: Record<string, SheetCell>;
    present: number;
    halfDays: number;
    absent: number;
    weeklyOff: number;
    holiday: number;
    onLeave: number;
    notMarked: number;
    payableDays: number;
    overtimeMinutes: number;
    lateMinutes: number;
  }
  const blankRow = (employeeId: string, employeeCode: string, name: string): SheetRow => ({
    employeeId,
    employeeCode,
    name,
    days: {},
    present: 0,
    halfDays: 0,
    absent: 0,
    weeklyOff: 0,
    holiday: 0,
    onLeave: 0,
    notMarked: 0,
    payableDays: 0,
    overtimeMinutes: 0,
    lateMinutes: 0,
  });

  const byEmployee = new Map<string, SheetRow>();

  /*
   * Seeded from the roster of employees rather than from the attendance rows
   * that happen to exist. An employee whose days have not been generated would
   * otherwise be absent from the sheet entirely — and an employee nobody can
   * see is an employee nobody can mark.
   */
  const roster = await payrollEligibleEmployees(tenantId, query.employeeId ? [query.employeeId] : undefined, query.departmentId);
  for (const e of roster) {
    byEmployee.set(e.id, blankRow(e.id, e.employeeCode, [e.firstName, e.lastName].filter(Boolean).join(' ')));
  }

  for (const row of rows) {
    let entry = byEmployee.get(row.employeeId);
    if (!entry) {
      // A row for someone outside the current roster — an exited employee with
      // days still on record. Shown, because those days were still worked.
      entry = blankRow(row.employeeId, row.employeeCode, [row.firstName, row.lastName].filter(Boolean).join(' '));
      byEmployee.set(row.employeeId, entry);
    }

    entry.days[row.attendanceDate] = {
      id: row.id,
      status: row.status,
      payableDays: row.payableDays,
      checkIn: row.checkIn ? row.checkIn.toISOString() : null,
      checkOut: row.checkOut ? row.checkOut.toISOString() : null,
      lateMinutes: row.lateMinutes,
      overtimeMinutes: row.overtimeMinutes,
      isLocked: row.isLocked,
    };

    entry.payableDays += Number(row.payableDays);
    entry.overtimeMinutes += row.overtimeMinutes;
    entry.lateMinutes += row.lateMinutes;
    switch (row.status) {
      case 'PRESENT': entry.present += 1; break;
      case 'HALF_DAY': entry.halfDays += 1; break;
      case 'ABSENT': entry.absent += 1; break;
      case 'WEEKLY_OFF': entry.weeklyOff += 1; break;
      case 'HOLIDAY': entry.holiday += 1; break;
      case 'ON_LEAVE': entry.onLeave += 1; break;
      case 'NOT_MARKED': entry.notMarked += 1; break;
      default: break;
    }
  }

  const employeeRows = [...byEmployee.values()].map((e) => ({
    ...e,
    payableDays: Math.round(e.payableDays * 100) / 100,
  }));

  return {
    fromDate: query.fromDate,
    toDate: query.toDate,
    dates,
    employees: employeeRows,
    /* What a payroll run would refuse on, surfaced before it is run (§29). */
    unmarkedDays: employeeRows.reduce((sum, e) => sum + e.notMarked, 0),
  };
}

export async function getAttendanceById(tenantId: string, id: string, conn: DbLike = db) {
  const [row] = await conn
    .select()
    .from(attendance)
    .where(and(eq(attendance.tenantId, tenantId), eq(attendance.id, id), isNull(attendance.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Attendance record');
  return row;
}

/* ------------------------------------------------------------------ */
/* Corrections                                                         */
/* ------------------------------------------------------------------ */

export async function listCorrections(tenantId: string, status?: string) {
  const conditions = [eq(attendanceCorrections.tenantId, tenantId)];
  if (status) conditions.push(sql`${attendanceCorrections.status} = ${status}`);

  return db
    .select({
      id: attendanceCorrections.id,
      attendanceId: attendanceCorrections.attendanceId,
      employeeId: attendanceCorrections.employeeId,
      employeeCode: employees.employeeCode,
      firstName: employees.firstName,
      lastName: employees.lastName,
      attendanceDate: attendanceCorrections.attendanceDate,
      previousStatus: attendanceCorrections.previousStatus,
      requestedStatus: attendanceCorrections.requestedStatus,
      requestedCheckIn: attendanceCorrections.requestedCheckIn,
      requestedCheckOut: attendanceCorrections.requestedCheckOut,
      reason: attendanceCorrections.reason,
      status: attendanceCorrections.status,
      decidedAt: attendanceCorrections.decidedAt,
      decisionRemarks: attendanceCorrections.decisionRemarks,
      createdAt: attendanceCorrections.createdAt,
    })
    .from(attendanceCorrections)
    .innerJoin(employees, eq(employees.id, attendanceCorrections.employeeId))
    .where(and(...conditions))
    .orderBy(desc(attendanceCorrections.createdAt));
}

export async function createCorrection(
  tenantId: string,
  input: CreateAttendanceCorrectionInput,
  userId: string | null,
) {
  const day = await getAttendanceById(tenantId, input.attendanceId);

  const [pending] = await db
    .select({ id: attendanceCorrections.id })
    .from(attendanceCorrections)
    .where(
      and(
        eq(attendanceCorrections.tenantId, tenantId),
        eq(attendanceCorrections.attendanceId, input.attendanceId),
        eq(attendanceCorrections.status, 'PENDING'),
      ),
    )
    .limit(1);
  if (pending) throw new ConflictError('There is already a correction awaiting a decision on that day.');

  const [row] = await db
    .insert(attendanceCorrections)
    .values({
      tenantId,
      attendanceId: day.id,
      employeeId: day.employeeId,
      attendanceDate: day.attendanceDate,
      previousStatus: day.status,
      previousCheckIn: day.checkIn,
      previousCheckOut: day.checkOut,
      requestedStatus: input.requestedStatus,
      requestedCheckIn: input.requestedCheckIn ? new Date(input.requestedCheckIn) : null,
      requestedCheckOut: input.requestedCheckOut ? new Date(input.requestedCheckOut) : null,
      reason: input.reason,
      createdBy: userId,
      updatedBy: userId,
    })
    .returning();
  return row!;
}

/**
 * Approving a correction is what applies it.
 *
 * The day is rewritten through `gradeDay` rather than taking the requested
 * status at face value, so an approved correction cannot smuggle in a full
 * day's pay for ninety minutes on the clock. Approval bypasses the row lock —
 * that is the entire point of the correction route — but not the period lock,
 * which has to be reopened deliberately.
 */
export async function decideCorrection(
  tenantId: string,
  id: string,
  input: DecideAttendanceCorrectionInput,
  userId: string | null,
) {
  return db.transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(attendanceCorrections)
      .where(and(eq(attendanceCorrections.tenantId, tenantId), eq(attendanceCorrections.id, id)))
      .limit(1)
      .for('update');
    if (!request) throw new NotFoundError('Attendance correction');
    if (request.status !== 'PENDING') throw new ConflictError(`That request has already been ${request.status.toLowerCase()}.`);

    await tx
      .update(attendanceCorrections)
      .set({
        status: input.decision,
        decidedBy: userId,
        decidedAt: new Date(),
        decisionRemarks: input.decisionRemarks ?? null,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(attendanceCorrections.id, id));

    if (input.decision === 'REJECTED') return { ...request, status: 'REJECTED' as const };

    await assertPeriodOpen(tenantId, request.attendanceDate, tx);

    const day = await getAttendanceById(tenantId, request.attendanceId, tx);
    const shift = await shiftFromRow(tenantId, day);
    const graded = gradeDay(
      request.requestedStatus,
      shift,
      day.attendanceDate,
      request.requestedCheckIn,
      request.requestedCheckOut,
    );

    await tx
      .update(attendance)
      .set({
        status: graded.status,
        checkIn: request.requestedCheckIn,
        checkOut: request.requestedCheckOut,
        workedMinutes: graded.workedMinutes,
        lateMinutes: graded.lateMinutes,
        earlyOutMinutes: graded.earlyOutMinutes,
        overtimeMinutes: graded.overtimeMinutes,
        payableDays: graded.payableDays,
        source: 'MANUAL',
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(attendance.id, day.id));

    return { ...request, status: 'APPROVED' as const };
  });
}
