import { and, asc, count, desc, eq, gte, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type {
  CreateOnDutyInput,
  CreateOvertimeClaimInput,
  CreatePermissionInput,
  DecideOvertimeInput,
  DecideRequestInput,
  HrRequestListQuery,
  OvertimeTypeInput,
} from '@pon/shared';

import {
  attendance,
  db,
  employees,
  onDutyRequests,
  overtimeClaims,
  overtimeTypes,
  payrollSettings,
  permissionRequests,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { nextDocumentNumber, type DbLike } from './number-series.service';
import { assertPeriodOpen, gradeDay } from './attendance.service';
import { datesBetween, getShiftOnDate, holidayMap, isWeeklyOff, toMinutes } from './shift.service';

/**
 * On duty, permission and overtime (spec §28).
 *
 * The rule these three share: raising a request changes nothing at all. The
 * approval is the only thing that writes, and it writes through `gradeDay` —
 * the same function the register itself uses — so an approval can never put the
 * attendance sheet into a state the sheet could not have reached on its own.
 *
 * Rejecting is therefore always safe, and approving is always reversible only
 * by another deliberate act, never by a later edit somewhere else.
 */

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

async function assertEmployee(tenantId: string, employeeId: string, conn: DbLike = db) {
  const [row] = await conn
    .select({ id: employees.id, code: employees.employeeCode, first: employees.firstName, last: employees.lastName })
    .from(employees)
    .where(and(eq(employees.tenantId, tenantId), eq(employees.id, employeeId), isNull(employees.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Employee');
  return row;
}

async function settingsFor(tenantId: string, conn: DbLike = db) {
  const [row] = await conn.select().from(payrollSettings).where(eq(payrollSettings.tenantId, tenantId)).limit(1);
  // No row yet means the tenant has not been through payroll setup. The schema
  // defaults are the same ones the table would have given, so reads work and
  // setup stays a deliberate step rather than a precondition.
  return (
    row ?? {
      permissionMaxMinutesPerRequest: 120,
      permissionMaxPerMonth: 2,
      permissionMaxMinutesPerMonth: 240,
    }
  );
}

/* ------------------------------------------------------------------ */
/* On duty                                                             */
/* ------------------------------------------------------------------ */

/**
 * The working days an on-duty request actually covers.
 *
 * Weekly offs and holidays are excluded — being on duty on a Sunday that was
 * already a paid day off does not make it a second paid day.
 */
async function workingDaysIn(
  tenantId: string,
  employeeId: string,
  fromDate: string,
  toDate: string,
  dayPortion: 'FULL_DAY' | 'FIRST_HALF' | 'SECOND_HALF',
): Promise<{ days: string[]; workingDays: number }> {
  const all = datesBetween(fromDate, toDate);
  const holidays = await holidayMap(tenantId, fromDate, toDate);

  const days: string[] = [];
  for (const date of all) {
    if (holidays.has(date)) continue;
    const shift = await getShiftOnDate(tenantId, employeeId, date);
    if (shift && isWeeklyOff(shift, date)) continue;
    days.push(date);
  }

  const portion = dayPortion === 'FULL_DAY' ? 1 : 0.5;
  return { days, workingDays: days.length * portion };
}

export async function listOnDuty(tenantId: string, query: HrRequestListQuery) {
  const conditions = [eq(onDutyRequests.tenantId, tenantId), isNull(onDutyRequests.deletedAt)];
  if (query.employeeId) conditions.push(eq(onDutyRequests.employeeId, query.employeeId));
  if (query.status) conditions.push(eq(onDutyRequests.status, query.status));
  if (query.fromDate) conditions.push(gte(onDutyRequests.toDate, query.fromDate));
  if (query.toDate) conditions.push(lte(onDutyRequests.fromDate, query.toDate));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: onDutyRequests.id,
        documentNumber: onDutyRequests.documentNumber,
        employeeId: onDutyRequests.employeeId,
        employeeCode: employees.employeeCode,
        firstName: employees.firstName,
        lastName: employees.lastName,
        fromDate: onDutyRequests.fromDate,
        toDate: onDutyRequests.toDate,
        dayPortion: onDutyRequests.dayPortion,
        purpose: onDutyRequests.purpose,
        location: onDutyRequests.location,
        reason: onDutyRequests.reason,
        workingDays: onDutyRequests.workingDays,
        status: onDutyRequests.status,
        decidedAt: onDutyRequests.decidedAt,
        decisionRemarks: onDutyRequests.decisionRemarks,
        createdAt: onDutyRequests.createdAt,
      })
      .from(onDutyRequests)
      .innerJoin(employees, eq(employees.id, onDutyRequests.employeeId))
      .where(where)
      .orderBy(desc(onDutyRequests.fromDate), desc(onDutyRequests.createdAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(onDutyRequests).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function createOnDuty(tenantId: string, input: CreateOnDutyInput, userId: string | null) {
  return db.transaction(async (tx) => {
    await assertEmployee(tenantId, input.employeeId, tx);

    /*
     * Overlap is checked against live requests only. A rejected request for the
     * same dates is history, not an obstacle to asking again.
     */
    const [clash] = await tx
      .select({ documentNumber: onDutyRequests.documentNumber, fromDate: onDutyRequests.fromDate })
      .from(onDutyRequests)
      .where(
        and(
          eq(onDutyRequests.tenantId, tenantId),
          eq(onDutyRequests.employeeId, input.employeeId),
          isNull(onDutyRequests.deletedAt),
          or(eq(onDutyRequests.status, 'PENDING'), eq(onDutyRequests.status, 'APPROVED')),
          lte(onDutyRequests.fromDate, input.toDate),
          gte(onDutyRequests.toDate, input.fromDate),
        ),
      )
      .limit(1);
    if (clash) {
      throw new ConflictError(`${clash.documentNumber} already covers those dates (from ${clash.fromDate}).`);
    }

    const { workingDays } = await workingDaysIn(
      tenantId,
      input.employeeId,
      input.fromDate,
      input.toDate,
      input.dayPortion,
    );
    if (workingDays === 0) {
      throw new ConflictError('Those dates are all weekly offs or holidays, so there is no working day to be on duty for.');
    }

    const documentNumber = await nextDocumentNumber(tx, tenantId, 'OD_REQUEST');

    const [row] = await tx
      .insert(onDutyRequests)
      .values({
        tenantId,
        employeeId: input.employeeId,
        documentNumber,
        fromDate: input.fromDate,
        toDate: input.toDate,
        dayPortion: input.dayPortion,
        purpose: input.purpose,
        location: input.location ?? null,
        reason: input.reason,
        workingDays: String(workingDays),
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();
    return row!;
  });
}

/**
 * Decides an on-duty request. Approving marks the covered days ON_OD.
 *
 * Days in a locked period stop the approval rather than being skipped quietly:
 * approving a request and then not applying half of it would leave the register
 * disagreeing with the decision that was recorded.
 */
export async function decideOnDuty(
  tenantId: string,
  id: string,
  input: DecideRequestInput,
  userId: string | null,
) {
  return db.transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(onDutyRequests)
      .where(and(eq(onDutyRequests.tenantId, tenantId), eq(onDutyRequests.id, id), isNull(onDutyRequests.deletedAt)))
      .limit(1)
      .for('update');
    if (!request) throw new NotFoundError('On-duty request');
    if (request.status !== 'PENDING') {
      throw new ConflictError(`That request has already been ${request.status.toLowerCase()}.`);
    }

    let daysApplied = 0;
    if (input.decision === 'APPROVED') {
      const { days } = await workingDaysIn(
        tenantId,
        request.employeeId,
        request.fromDate,
        request.toDate,
        request.dayPortion,
      );
      for (const date of days) await assertPeriodOpen(tenantId, date, tx);

      for (const date of days) {
        const shift = await getShiftOnDate(tenantId, request.employeeId, date, tx);
        // A half-day OD is recorded as a half day, not as a full one: the
        // employee was at their desk for the other half, and that half is
        // graded by the register in the ordinary way.
        const status = request.dayPortion === 'FULL_DAY' ? 'ON_OD' : 'HALF_DAY';
        const graded = gradeDay(status, shift, date, null, null);

        const [existing] = await tx
          .select({ id: attendance.id, isLocked: attendance.isLocked })
          .from(attendance)
          .where(
            and(
              eq(attendance.tenantId, tenantId),
              eq(attendance.employeeId, request.employeeId),
              eq(attendance.attendanceDate, date),
              isNull(attendance.deletedAt),
            ),
          )
          .limit(1);

        if (existing?.isLocked) {
          throw new ConflictError(`${date} is locked. Reopen the period before approving this request.`);
        }

        const values = {
          tenantId,
          employeeId: request.employeeId,
          attendanceDate: date,
          shiftId: shift?.id ?? null,
          shiftCode: shift?.code ?? null,
          shiftStartTime: shift?.startTime ?? null,
          shiftEndTime: shift?.endTime ?? null,
          status: graded.status,
          source: 'SYSTEM' as const,
          payableDays: graded.payableDays,
          remarks: `On duty — ${request.documentNumber}`,
          updatedBy: userId,
          updatedAt: new Date(),
        };

        if (existing) {
          await tx.update(attendance).set(values).where(eq(attendance.id, existing.id));
        } else {
          await tx.insert(attendance).values({ ...values, createdBy: userId });
        }
        daysApplied += 1;
      }
    }

    const [updated] = await tx
      .update(onDutyRequests)
      .set({
        status: input.decision,
        decidedBy: userId,
        decidedAt: new Date(),
        decisionRemarks: input.decisionRemarks ?? null,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(onDutyRequests.id, id))
      .returning();

    return { ...updated!, daysApplied };
  });
}

/* ------------------------------------------------------------------ */
/* Permission                                                          */
/* ------------------------------------------------------------------ */

export async function listPermissions(tenantId: string, query: HrRequestListQuery) {
  const conditions = [eq(permissionRequests.tenantId, tenantId), isNull(permissionRequests.deletedAt)];
  if (query.employeeId) conditions.push(eq(permissionRequests.employeeId, query.employeeId));
  if (query.status) conditions.push(eq(permissionRequests.status, query.status));
  if (query.fromDate) conditions.push(gte(permissionRequests.permissionDate, query.fromDate));
  if (query.toDate) conditions.push(lte(permissionRequests.permissionDate, query.toDate));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: permissionRequests.id,
        documentNumber: permissionRequests.documentNumber,
        employeeId: permissionRequests.employeeId,
        employeeCode: employees.employeeCode,
        firstName: employees.firstName,
        lastName: employees.lastName,
        permissionDate: permissionRequests.permissionDate,
        fromTime: permissionRequests.fromTime,
        toTime: permissionRequests.toTime,
        minutes: permissionRequests.minutes,
        reason: permissionRequests.reason,
        status: permissionRequests.status,
        decidedAt: permissionRequests.decidedAt,
        decisionRemarks: permissionRequests.decisionRemarks,
        createdAt: permissionRequests.createdAt,
      })
      .from(permissionRequests)
      .innerJoin(employees, eq(employees.id, permissionRequests.employeeId))
      .where(where)
      .orderBy(desc(permissionRequests.permissionDate), desc(permissionRequests.createdAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(permissionRequests).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

/** What an employee has already used of the month's permission allowance. */
export async function permissionUsage(tenantId: string, employeeId: string, monthDate: string, conn: DbLike = db) {
  const monthStart = `${monthDate.slice(0, 7)}-01`;
  const [y, m] = monthStart.split('-').map(Number);
  const monthEnd = new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);

  const [row] = await conn
    .select({ used: count(), minutes: sql<number>`coalesce(sum(${permissionRequests.minutes}), 0)` })
    .from(permissionRequests)
    .where(
      and(
        eq(permissionRequests.tenantId, tenantId),
        eq(permissionRequests.employeeId, employeeId),
        isNull(permissionRequests.deletedAt),
        // Pending requests count against the allowance. Letting somebody queue
        // five requests that each look fine on its own and only fail on the
        // fifth approval is a worse experience than saying so at the fourth.
        or(eq(permissionRequests.status, 'PENDING'), eq(permissionRequests.status, 'APPROVED')),
        gte(permissionRequests.permissionDate, monthStart),
        lte(permissionRequests.permissionDate, monthEnd),
      ),
    );

  const settings = await settingsFor(tenantId, conn);
  return {
    monthStart,
    monthEnd,
    used: row?.used ?? 0,
    minutesUsed: num(row?.minutes),
    maxPerMonth: settings.permissionMaxPerMonth,
    maxMinutesPerMonth: settings.permissionMaxMinutesPerMonth,
    maxMinutesPerRequest: settings.permissionMaxMinutesPerRequest,
  };
}

export async function createPermission(tenantId: string, input: CreatePermissionInput, userId: string | null) {
  return db.transaction(async (tx) => {
    await assertEmployee(tenantId, input.employeeId, tx);

    const minutes = toMinutes(input.toTime) - toMinutes(input.fromTime);
    if (minutes <= 0) throw new ConflictError('The end time must be after the start time.');

    const usage = await permissionUsage(tenantId, input.employeeId, input.permissionDate, tx);

    // Each limit is checked separately so the message names the one that was
    // actually hit, rather than a generic refusal.
    if (usage.maxMinutesPerRequest > 0 && minutes > usage.maxMinutesPerRequest) {
      throw new ConflictError(
        `A single permission may not exceed ${usage.maxMinutesPerRequest} minutes. This one is ${minutes}.`,
      );
    }
    if (usage.maxPerMonth > 0 && usage.used >= usage.maxPerMonth) {
      throw new ConflictError(
        `${usage.used} of ${usage.maxPerMonth} permissions have already been used this month.`,
      );
    }
    if (usage.maxMinutesPerMonth > 0 && usage.minutesUsed + minutes > usage.maxMinutesPerMonth) {
      throw new ConflictError(
        `That would take the month to ${usage.minutesUsed + minutes} minutes, over the limit of ${usage.maxMinutesPerMonth}.`,
      );
    }

    const [clash] = await tx
      .select({ documentNumber: permissionRequests.documentNumber })
      .from(permissionRequests)
      .where(
        and(
          eq(permissionRequests.tenantId, tenantId),
          eq(permissionRequests.employeeId, input.employeeId),
          eq(permissionRequests.permissionDate, input.permissionDate),
          isNull(permissionRequests.deletedAt),
          or(eq(permissionRequests.status, 'PENDING'), eq(permissionRequests.status, 'APPROVED')),
          // Overlapping windows on the same day, compared as strings — safe
          // because HH:MM in 24-hour form sorts the same way as the clock.
          lte(permissionRequests.fromTime, input.toTime),
          gte(permissionRequests.toTime, input.fromTime),
        ),
      )
      .limit(1);
    if (clash) throw new ConflictError(`${clash.documentNumber} already covers part of that time.`);

    const documentNumber = await nextDocumentNumber(tx, tenantId, 'PERMISSION_REQUEST');

    const [row] = await tx
      .insert(permissionRequests)
      .values({
        tenantId,
        employeeId: input.employeeId,
        documentNumber,
        permissionDate: input.permissionDate,
        fromTime: input.fromTime,
        toTime: input.toTime,
        minutes,
        reason: input.reason,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();
    return row!;
  });
}

/**
 * Decides a permission request.
 *
 * Approving records the minutes on the day rather than changing its status: the
 * employee was present, just for less of the shift. Whether that shortfall
 * costs them anything is a payroll question, and payroll reads the minutes.
 */
export async function decidePermission(
  tenantId: string,
  id: string,
  input: DecideRequestInput,
  userId: string | null,
) {
  return db.transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(permissionRequests)
      .where(and(eq(permissionRequests.tenantId, tenantId), eq(permissionRequests.id, id), isNull(permissionRequests.deletedAt)))
      .limit(1)
      .for('update');
    if (!request) throw new NotFoundError('Permission request');
    if (request.status !== 'PENDING') {
      throw new ConflictError(`That request has already been ${request.status.toLowerCase()}.`);
    }

    if (input.decision === 'APPROVED') {
      await assertPeriodOpen(tenantId, request.permissionDate, tx);

      const [day] = await tx
        .select({ id: attendance.id, isLocked: attendance.isLocked, permissionMinutes: attendance.permissionMinutes })
        .from(attendance)
        .where(
          and(
            eq(attendance.tenantId, tenantId),
            eq(attendance.employeeId, request.employeeId),
            eq(attendance.attendanceDate, request.permissionDate),
            isNull(attendance.deletedAt),
          ),
        )
        .limit(1);

      if (day?.isLocked) {
        throw new ConflictError(`${request.permissionDate} is locked. Reopen the period before approving this request.`);
      }
      // Added to whatever is already there: two approved permissions on one day
      // are two absences from the shift, not one that replaces the other.
      if (day) {
        await tx
          .update(attendance)
          .set({ permissionMinutes: day.permissionMinutes + request.minutes, updatedBy: userId, updatedAt: new Date() })
          .where(eq(attendance.id, day.id));
      }
      // No attendance row yet means the roster has not reached that day. The
      // approval still stands; the minutes are on the request and are picked up
      // when the day is generated.
    }

    const [updated] = await tx
      .update(permissionRequests)
      .set({
        status: input.decision,
        decidedBy: userId,
        decidedAt: new Date(),
        decisionRemarks: input.decisionRemarks ?? null,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(permissionRequests.id, id))
      .returning();
    return updated!;
  });
}

/* ------------------------------------------------------------------ */
/* Overtime                                                            */
/* ------------------------------------------------------------------ */

export async function listOvertimeClaims(tenantId: string, query: HrRequestListQuery) {
  const conditions = [eq(overtimeClaims.tenantId, tenantId), isNull(overtimeClaims.deletedAt)];
  if (query.employeeId) conditions.push(eq(overtimeClaims.employeeId, query.employeeId));
  if (query.status) conditions.push(eq(overtimeClaims.status, query.status));
  if (query.fromDate) conditions.push(gte(overtimeClaims.overtimeDate, query.fromDate));
  if (query.toDate) conditions.push(lte(overtimeClaims.overtimeDate, query.toDate));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: overtimeClaims.id,
        documentNumber: overtimeClaims.documentNumber,
        employeeId: overtimeClaims.employeeId,
        employeeCode: employees.employeeCode,
        firstName: employees.firstName,
        lastName: employees.lastName,
        overtimeDate: overtimeClaims.overtimeDate,
        overtimeTypeId: overtimeClaims.overtimeTypeId,
        overtimeTypeName: overtimeTypes.name,
        recordedMinutes: overtimeClaims.recordedMinutes,
        claimedMinutes: overtimeClaims.claimedMinutes,
        approvedMinutes: overtimeClaims.approvedMinutes,
        rateBasis: overtimeClaims.rateBasis,
        rateMultiplier: overtimeClaims.rateMultiplier,
        rateFlatPerHour: overtimeClaims.rateFlatPerHour,
        reason: overtimeClaims.reason,
        status: overtimeClaims.status,
        decidedAt: overtimeClaims.decidedAt,
        decisionRemarks: overtimeClaims.decisionRemarks,
        createdAt: overtimeClaims.createdAt,
      })
      .from(overtimeClaims)
      .innerJoin(employees, eq(employees.id, overtimeClaims.employeeId))
      .innerJoin(overtimeTypes, eq(overtimeTypes.id, overtimeClaims.overtimeTypeId))
      .where(where)
      .orderBy(desc(overtimeClaims.overtimeDate), desc(overtimeClaims.createdAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(overtimeClaims).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function createOvertimeClaim(tenantId: string, input: CreateOvertimeClaimInput, userId: string | null) {
  return db.transaction(async (tx) => {
    await assertEmployee(tenantId, input.employeeId, tx);

    const [type] = await tx
      .select()
      .from(overtimeTypes)
      .where(and(eq(overtimeTypes.tenantId, tenantId), eq(overtimeTypes.id, input.overtimeTypeId), isNull(overtimeTypes.deletedAt)))
      .limit(1);
    if (!type) throw new NotFoundError('Overtime type');

    if (type.maxMinutesPerDay > 0 && input.claimedMinutes > type.maxMinutesPerDay) {
      throw new ConflictError(
        `${type.name} allows at most ${type.maxMinutesPerDay} minutes a day. This claim is ${input.claimedMinutes}.`,
      );
    }

    /*
     * Checked here as well as by the partial unique index. The index is what
     * actually guarantees two concurrent claims cannot both land; this is what
     * gives the ordinary, sequential case a message that says what went wrong
     * instead of a bare constraint violation.
     */
    const [existingClaim] = await tx
      .select({ documentNumber: overtimeClaims.documentNumber, status: overtimeClaims.status })
      .from(overtimeClaims)
      .where(
        and(
          eq(overtimeClaims.tenantId, tenantId),
          eq(overtimeClaims.employeeId, input.employeeId),
          eq(overtimeClaims.overtimeDate, input.overtimeDate),
          isNull(overtimeClaims.deletedAt),
          or(eq(overtimeClaims.status, 'PENDING'), eq(overtimeClaims.status, 'APPROVED')),
        ),
      )
      .limit(1);
    if (existingClaim) {
      throw new ConflictError(
        `${existingClaim.documentNumber} already claims ${input.overtimeDate} and is ${existingClaim.status.toLowerCase()}.`,
      );
    }

    const [day] = await tx
      .select({ id: attendance.id, overtimeMinutes: attendance.overtimeMinutes, status: attendance.status })
      .from(attendance)
      .where(
        and(
          eq(attendance.tenantId, tenantId),
          eq(attendance.employeeId, input.employeeId),
          eq(attendance.attendanceDate, input.overtimeDate),
          isNull(attendance.deletedAt),
        ),
      )
      .limit(1);

    /*
     * The register is evidence, not a gate. A claim above what was recorded is
     * allowed through — a device can miss a punch — but the recorded figure is
     * copied onto the claim so the approver sees the discrepancy instead of
     * having to go and look for it.
     */
    const recordedMinutes = day?.overtimeMinutes ?? 0;

    const documentNumber = await nextDocumentNumber(tx, tenantId, 'OVERTIME');

    const [row] = await tx
      .insert(overtimeClaims)
      .values({
        tenantId,
        employeeId: input.employeeId,
        documentNumber,
        overtimeDate: input.overtimeDate,
        attendanceId: day?.id ?? null,
        overtimeTypeId: type.id,
        recordedMinutes,
        claimedMinutes: input.claimedMinutes,
        reason: input.reason ?? null,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();
    return row!;
  });
}

/**
 * Decides an overtime claim.
 *
 * `approvedMinutes` defaults to what was claimed but may be cut back; it can
 * never exceed the claim, because approving more than somebody asked for is not
 * an approval. The rate is frozen onto the claim at this moment, so editing the
 * overtime type later changes future claims and nothing about this one.
 */
export async function decideOvertimeClaim(
  tenantId: string,
  id: string,
  input: DecideOvertimeInput,
  userId: string | null,
) {
  return db.transaction(async (tx) => {
    const [claim] = await tx
      .select()
      .from(overtimeClaims)
      .where(and(eq(overtimeClaims.tenantId, tenantId), eq(overtimeClaims.id, id), isNull(overtimeClaims.deletedAt)))
      .limit(1)
      .for('update');
    if (!claim) throw new NotFoundError('Overtime claim');
    if (claim.status !== 'PENDING') {
      throw new ConflictError(`That claim has already been ${claim.status.toLowerCase()}.`);
    }

    if (input.decision === 'REJECTED') {
      const [rejected] = await tx
        .update(overtimeClaims)
        .set({
          status: 'REJECTED',
          approvedMinutes: 0,
          decidedBy: userId,
          decidedAt: new Date(),
          decisionRemarks: input.decisionRemarks ?? null,
          updatedBy: userId,
          updatedAt: new Date(),
        })
        .where(eq(overtimeClaims.id, id))
        .returning();
      return rejected!;
    }

    await assertPeriodOpen(tenantId, claim.overtimeDate, tx);

    const approvedMinutes = input.approvedMinutes ?? claim.claimedMinutes;
    if (approvedMinutes > claim.claimedMinutes) {
      throw new ConflictError(
        `Only ${claim.claimedMinutes} minutes were claimed; ${approvedMinutes} cannot be approved.`,
      );
    }

    const [type] = await tx
      .select()
      .from(overtimeTypes)
      .where(eq(overtimeTypes.id, claim.overtimeTypeId))
      .limit(1);
    if (!type) throw new NotFoundError('Overtime type');
    if (type.maxMinutesPerDay > 0 && approvedMinutes > type.maxMinutesPerDay) {
      throw new ConflictError(`${type.name} allows at most ${type.maxMinutesPerDay} minutes a day.`);
    }

    const [updated] = await tx
      .update(overtimeClaims)
      .set({
        status: 'APPROVED',
        approvedMinutes,
        rateBasis: type.calculationBasis,
        rateMultiplier: type.multiplier,
        rateFlatPerHour: type.flatRatePerHour,
        decidedBy: userId,
        decidedAt: new Date(),
        decisionRemarks: input.decisionRemarks ?? null,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(overtimeClaims.id, id))
      .returning();
    return updated!;
  });
}

/* ------------------------------------------------------------------ */
/* Cancelling                                                          */
/* ------------------------------------------------------------------ */

/**
 * Withdraws a request that has not been decided.
 *
 * Only PENDING requests can be cancelled. Undoing an approval is a different
 * act with different consequences — the register has already been written — and
 * it belongs to whoever can reopen the period, not to whoever raised the form.
 */
export async function cancelRequest(
  tenantId: string,
  kind: 'ON_DUTY' | 'PERMISSION' | 'OVERTIME',
  id: string,
  userId: string | null,
) {
  const table = kind === 'ON_DUTY' ? onDutyRequests : kind === 'PERMISSION' ? permissionRequests : overtimeClaims;

  const [row] = await db
    .select({ id: table.id, status: table.status, documentNumber: table.documentNumber })
    .from(table)
    .where(and(eq(table.tenantId, tenantId), eq(table.id, id), isNull(table.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Request');
  if (row.status !== 'PENDING') {
    throw new ConflictError(
      `${row.documentNumber} has already been ${row.status.toLowerCase()} and can no longer be cancelled.`,
    );
  }

  const [updated] = await db
    .update(table)
    .set({ status: 'CANCELLED', updatedBy: userId, updatedAt: new Date() })
    .where(eq(table.id, id))
    .returning();
  return updated!;
}

/* ------------------------------------------------------------------ */
/* Overtime types                                                      */
/* ------------------------------------------------------------------ */

export async function listOvertimeTypes(tenantId: string, includeInactive = false) {
  const conditions = [eq(overtimeTypes.tenantId, tenantId), isNull(overtimeTypes.deletedAt)];
  if (!includeInactive) conditions.push(eq(overtimeTypes.isActive, true));
  return db
    .select()
    .from(overtimeTypes)
    .where(and(...conditions))
    .orderBy(desc(overtimeTypes.isDefault), asc(overtimeTypes.sortOrder), asc(overtimeTypes.name));
}

export async function upsertOvertimeType(
  tenantId: string,
  id: string | null,
  input: OvertimeTypeInput,
  userId: string | null,
) {
  return db.transaction(async (tx) => {
    const [clash] = await tx
      .select({ id: overtimeTypes.id })
      .from(overtimeTypes)
      .where(and(eq(overtimeTypes.tenantId, tenantId), eq(overtimeTypes.code, input.code), isNull(overtimeTypes.deletedAt)))
      .limit(1);
    if (clash && clash.id !== id) throw new ConflictError(`An overtime type with code "${input.code}" already exists`);

    if (input.isDefault) {
      await tx
        .update(overtimeTypes)
        .set({ isDefault: false })
        .where(
          and(
            eq(overtimeTypes.tenantId, tenantId),
            eq(overtimeTypes.isDefault, true),
            isNull(overtimeTypes.deletedAt),
            id ? ne(overtimeTypes.id, id) : undefined,
          ),
        );
    }

    // Numerics cross the wire as numbers and are stored as strings; converting
    // once here keeps every caller from having to remember which is which.
    const values = {
      ...input,
      description: input.description ?? null,
      multiplier: String(num(input.multiplier)),
      flatRatePerHour: input.flatRatePerHour == null ? null : String(num(input.flatRatePerHour)),
      tenantId,
      updatedBy: userId,
      updatedAt: new Date(),
    };

    if (id) {
      const [row] = await tx
        .update(overtimeTypes)
        .set(values)
        .where(and(eq(overtimeTypes.tenantId, tenantId), eq(overtimeTypes.id, id)))
        .returning();
      if (!row) throw new NotFoundError('Overtime type');
      return row;
    }
    const [row] = await tx
      .insert(overtimeTypes)
      .values({ ...values, createdBy: userId })
      .returning();
    return row!;
  });
}
