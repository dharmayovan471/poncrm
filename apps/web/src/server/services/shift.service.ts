import { and, asc, count, desc, eq, gte, isNull, lte, or, sql } from 'drizzle-orm';
import type { AssignShiftInput, ShiftInput } from '@pon/shared';

import { db, employees, holidays, shiftAssignments, shifts } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import type { DbLike } from './number-series.service';

/**
 * Shifts and who works them (spec §25).
 *
 * This module owns the calendar: given an employee and a date it answers what
 * shift applied, whether the day was a weekly off or a holiday, and what the
 * timings were. Attendance, leave and payroll all read those answers from here
 * rather than re-deriving them, so a company that works alternate Saturdays is
 * configured once.
 */

export type ShiftRow = typeof shifts.$inferSelect;

/* ------------------------------------------------------------------ */
/* Shift master                                                        */
/* ------------------------------------------------------------------ */

export async function listShifts(tenantId: string, includeInactive = false) {
  const conditions = [eq(shifts.tenantId, tenantId), isNull(shifts.deletedAt)];
  if (!includeInactive) conditions.push(eq(shifts.isActive, true));

  return db
    .select()
    .from(shifts)
    .where(and(...conditions))
    .orderBy(desc(shifts.isDefault), asc(shifts.name));
}

export async function getShiftById(tenantId: string, id: string, conn: DbLike = db) {
  const [row] = await conn
    .select()
    .from(shifts)
    .where(and(eq(shifts.tenantId, tenantId), eq(shifts.id, id), isNull(shifts.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Shift');
  return row;
}

async function assertCodeAvailable(tenantId: string, code: string, exceptId?: string) {
  const conditions = [eq(shifts.tenantId, tenantId), eq(shifts.code, code), isNull(shifts.deletedAt)];
  const [existing] = await db
    .select({ id: shifts.id })
    .from(shifts)
    .where(and(...conditions))
    .limit(1);
  if (existing && existing.id !== exceptId) throw new ConflictError(`A shift with code "${code}" already exists`);
}

/** Only one shift can be the default, so making one default clears the other. */
async function clearOtherDefaults(conn: DbLike, tenantId: string, exceptId?: string) {
  await conn
    .update(shifts)
    .set({ isDefault: false })
    .where(
      and(
        eq(shifts.tenantId, tenantId),
        eq(shifts.isDefault, true),
        isNull(shifts.deletedAt),
        exceptId ? sql`${shifts.id} <> ${exceptId}` : undefined,
      ),
    );
}

export async function createShift(tenantId: string, input: ShiftInput, userId: string | null) {
  await assertCodeAvailable(tenantId, input.code);

  return db.transaction(async (tx) => {
    if (input.isDefault) await clearOtherDefaults(tx, tenantId);
    const [row] = await tx
      .insert(shifts)
      .values({
        ...input,
        description: input.description ?? null,
        alternateOffDay: input.alternateOffDay ?? null,
        tenantId,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();
    return row!;
  });
}

/**
 * Edits a shift.
 *
 * Attendance already marked is untouched: those rows carry their own copy of
 * the timings they were judged against, so this only changes how days marked
 * from now on are treated.
 */
export async function updateShift(tenantId: string, id: string, input: ShiftInput, userId: string | null) {
  const existing = await getShiftById(tenantId, id);
  if (input.code !== existing.code) await assertCodeAvailable(tenantId, input.code, id);

  return db.transaction(async (tx) => {
    if (input.isDefault) await clearOtherDefaults(tx, tenantId, id);
    const [row] = await tx
      .update(shifts)
      .set({
        ...input,
        description: input.description ?? null,
        alternateOffDay: input.alternateOffDay ?? null,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(and(eq(shifts.tenantId, tenantId), eq(shifts.id, id)))
      .returning();
    return row!;
  });
}

/**
 * Retires a shift.
 *
 * Soft-deleted rather than removed, because attendance rows point at it and a
 * roster printed last month must still name the shift it was worked on.
 */
export async function deleteShift(tenantId: string, id: string, userId: string | null) {
  await getShiftById(tenantId, id);

  const [assignedRow] = await db
    .select({ assigned: count() })
    .from(shiftAssignments)
    .where(
      and(
        eq(shiftAssignments.tenantId, tenantId),
        eq(shiftAssignments.shiftId, id),
        isNull(shiftAssignments.effectiveTo),
        isNull(shiftAssignments.deletedAt),
      ),
    );
  const assigned = assignedRow?.assigned ?? 0;
  if (assigned > 0) {
    throw new ConflictError(
      `${assigned} employee(s) are still on this shift. Move them to another shift before retiring it.`,
    );
  }

  await db
    .update(shifts)
    .set({ deletedAt: new Date(), isActive: false, isDefault: false, updatedBy: userId, updatedAt: new Date() })
    .where(and(eq(shifts.tenantId, tenantId), eq(shifts.id, id)));
  return { message: 'Shift retired' };
}

/* ------------------------------------------------------------------ */
/* Assignment                                                          */
/* ------------------------------------------------------------------ */

export async function listAssignments(tenantId: string, employeeId: string) {
  return db
    .select({
      id: shiftAssignments.id,
      shiftId: shiftAssignments.shiftId,
      shiftCode: shifts.code,
      shiftName: shifts.name,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      effectiveFrom: shiftAssignments.effectiveFrom,
      effectiveTo: shiftAssignments.effectiveTo,
      remarks: shiftAssignments.remarks,
      createdAt: shiftAssignments.createdAt,
    })
    .from(shiftAssignments)
    .innerJoin(shifts, eq(shifts.id, shiftAssignments.shiftId))
    .where(
      and(
        eq(shiftAssignments.tenantId, tenantId),
        eq(shiftAssignments.employeeId, employeeId),
        isNull(shiftAssignments.deletedAt),
      ),
    )
    .orderBy(desc(shiftAssignments.effectiveFrom));
}

/**
 * Moves an employee onto a shift from a date.
 *
 * The same shape as a salary revision: the open assignment is locked, closed
 * the day before, and a new row opened — so history says which shift applied on
 * any past date rather than only which one applies now.
 */
export async function assignShift(tenantId: string, input: AssignShiftInput, userId: string | null) {
  return db.transaction(async (tx) => {
    const [employee] = await tx
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.tenantId, tenantId), eq(employees.id, input.employeeId), isNull(employees.deletedAt)))
      .limit(1);
    if (!employee) throw new NotFoundError('Employee');

    await getShiftById(tenantId, input.shiftId, tx);

    const [current] = await tx
      .select()
      .from(shiftAssignments)
      .where(
        and(
          eq(shiftAssignments.tenantId, tenantId),
          eq(shiftAssignments.employeeId, input.employeeId),
          isNull(shiftAssignments.effectiveTo),
          isNull(shiftAssignments.deletedAt),
        ),
      )
      .limit(1)
      .for('update');

    if (current) {
      if (current.effectiveFrom >= input.effectiveFrom) {
        throw new ConflictError(
          `This employee is already on a shift from ${current.effectiveFrom}. A change must start after that.`,
        );
      }
      if (current.shiftId === input.shiftId) {
        throw new ConflictError('The employee is already on this shift.');
      }
      await tx
        .update(shiftAssignments)
        .set({ effectiveTo: dayBefore(input.effectiveFrom), updatedBy: userId, updatedAt: new Date() })
        .where(eq(shiftAssignments.id, current.id));
    }

    const [row] = await tx
      .insert(shiftAssignments)
      .values({
        tenantId,
        employeeId: input.employeeId,
        shiftId: input.shiftId,
        effectiveFrom: input.effectiveFrom,
        remarks: input.remarks ?? null,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();
    return row!;
  });
}

/**
 * The shift an employee worked on a given date.
 *
 * Falls back to the tenant default when nobody has been assigned — a company
 * with one shift should not have to assign every employee to it by hand before
 * attendance works at all. Returns null only when there is no default either.
 */
export async function getShiftOnDate(
  tenantId: string,
  employeeId: string,
  onDate: string,
  conn: DbLike = db,
): Promise<ShiftRow | null> {
  const [assigned] = await conn
    .select({ shift: shifts })
    .from(shiftAssignments)
    .innerJoin(shifts, eq(shifts.id, shiftAssignments.shiftId))
    .where(
      and(
        eq(shiftAssignments.tenantId, tenantId),
        eq(shiftAssignments.employeeId, employeeId),
        isNull(shiftAssignments.deletedAt),
        lte(shiftAssignments.effectiveFrom, onDate),
        or(isNull(shiftAssignments.effectiveTo), gte(shiftAssignments.effectiveTo, onDate)),
      ),
    )
    .limit(1);
  if (assigned) return assigned.shift;

  const [fallback] = await conn
    .select()
    .from(shifts)
    .where(and(eq(shifts.tenantId, tenantId), eq(shifts.isDefault, true), isNull(shifts.deletedAt)))
    .limit(1);
  return fallback ?? null;
}

/* ------------------------------------------------------------------ */
/* Calendar                                                            */
/* ------------------------------------------------------------------ */

/** The day before an ISO date, without dragging a date library in. */
export function dayBefore(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Every date from `from` to `to` inclusive. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const cursor = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (cursor <= end) {
    out.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

/**
 * Whether a date is a weekly off for a shift.
 *
 * Handles the alternate-Saturday pattern by counting which occurrence of that
 * weekday the date is within its month — the 15th of a month that starts on a
 * Saturday is the 3rd Saturday, and `Math.ceil(day / 7)` says so without a
 * table of dates.
 */
export function isWeeklyOff(shift: Pick<ShiftRow, 'weeklyOffDays' | 'alternateOffDay' | 'alternateOffWeeks'>, isoDate: string): boolean {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const weekday = d.getUTCDay();

  if ((shift.weeklyOffDays ?? []).includes(weekday)) return true;

  if (shift.alternateOffDay !== null && shift.alternateOffDay === weekday) {
    const occurrence = Math.ceil(d.getUTCDate() / 7);
    return (shift.alternateOffWeeks ?? []).includes(occurrence);
  }
  return false;
}

/**
 * The tenant's holidays in a range, as a date -> name map.
 *
 * Recurring holidays are matched on month and day so a single row covers every
 * year, which is how they are entered.
 */
export async function holidayMap(tenantId: string, from: string, to: string, conn: DbLike = db) {
  const rows = await conn
    .select({
      name: holidays.name,
      holidayDate: holidays.holidayDate,
      isRecurringYearly: holidays.isRecurringYearly,
    })
    .from(holidays)
    .where(and(eq(holidays.tenantId, tenantId), eq(holidays.isActive, true), isNull(holidays.deletedAt)));

  const map = new Map<string, string>();
  const range = datesBetween(from, to);
  for (const row of rows) {
    if (row.isRecurringYearly) {
      const monthDay = row.holidayDate.slice(5);
      for (const date of range) if (date.slice(5) === monthDay) map.set(date, row.name);
    } else if (row.holidayDate >= from && row.holidayDate <= to) {
      map.set(row.holidayDate, row.name);
    }
  }
  return map;
}

/**
 * Minutes from the shift's start to its end, break excluded.
 *
 * A shift ending at or before it starts has crossed midnight, so a day is added
 * — 22:00 to 06:00 is eight hours, not minus sixteen.
 */
export function shiftDurationMinutes(shift: Pick<ShiftRow, 'startTime' | 'endTime' | 'breakMinutes'>): number {
  const start = toMinutes(shift.startTime);
  let end = toMinutes(shift.endTime);
  if (end <= start) end += 24 * 60;
  return Math.max(0, end - start - shift.breakMinutes);
}

export function toMinutes(clock: string): number {
  const [h, m] = clock.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** The shift's start as a real instant on a given date. */
export function shiftStartAt(isoDate: string, clock: string): Date {
  return new Date(`${isoDate}T${clock}:00`);
}

/** The shift's end as a real instant, rolled to the next day when it crosses midnight. */
export function shiftEndAt(isoDate: string, startClock: string, endClock: string): Date {
  const crossesMidnight = toMinutes(endClock) <= toMinutes(startClock);
  const date = crossesMidnight ? nextDay(isoDate) : isoDate;
  return new Date(`${date}T${endClock}:00`);
}

export function nextDay(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
