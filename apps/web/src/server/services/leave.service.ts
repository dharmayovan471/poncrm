import { and, asc, count, desc, eq, gte, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type {
  AdjustLeaveBalanceInput,
  CreateLeaveRequestInput,
  DecideLeaveInput,
  LeaveBalanceQuery,
  LeaveListQuery,
  LeavePolicyInput,
  LeaveTypeInput,
  RunAccrualInput,
  RunCarryForwardInput,
} from '@pon/shared';

import {
  attendance,
  db,
  employeeCategories,
  employees,
  employmentStatuses,
  grades,
  leaveAccrualRuns,
  leaveBalances,
  leaveCarryForwardRuns,
  leaveLedger,
  leavePolicies,
  leavePolicyItems,
  leaveRequestDays,
  leaveRequests,
  leaveTypes,
} from '../db';
import { ConflictError, NotFoundError, isForeignKeyViolation } from '@/lib/http';
import { nextDocumentNumber, type DbLike } from './number-series.service';
import { assertPeriodOpen, gradeDay } from './attendance.service';
import { datesBetween, getShiftOnDate, holidayMap, isWeeklyOff } from './shift.service';

/**
 * Leave (spec §32–34).
 *
 * Two rules shape everything here.
 *
 * First, a balance is never simply set. Every movement goes through
 * `postLedger`, which locks the balance row, applies the change and writes a
 * row saying what happened and what the balance became. A balance that cannot
 * be explained line by line is not worth having.
 *
 * Second, the cost of a request is computed once, when it is raised, and frozen
 * onto it. Recomputing at approval against a calendar that has since gained a
 * holiday would quietly change what the approver is agreeing to.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export type LeaveTypeRow = typeof leaveTypes.$inferSelect;

/* ------------------------------------------------------------------ */
/* Leave types                                                         */
/* ------------------------------------------------------------------ */

export async function listLeaveTypes(tenantId: string, includeInactive = false) {
  const conditions = [eq(leaveTypes.tenantId, tenantId), isNull(leaveTypes.deletedAt)];
  if (!includeInactive) conditions.push(eq(leaveTypes.isActive, true));
  return db
    .select()
    .from(leaveTypes)
    .where(and(...conditions))
    .orderBy(asc(leaveTypes.sortOrder), asc(leaveTypes.name));
}

export async function getLeaveType(tenantId: string, id: string, conn: DbLike = db) {
  const [row] = await conn
    .select()
    .from(leaveTypes)
    .where(and(eq(leaveTypes.tenantId, tenantId), eq(leaveTypes.id, id), isNull(leaveTypes.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Leave type');
  return row;
}

export async function upsertLeaveType(tenantId: string, id: string | null, input: LeaveTypeInput, userId: string | null) {
  const [clash] = await db
    .select({ id: leaveTypes.id })
    .from(leaveTypes)
    .where(and(eq(leaveTypes.tenantId, tenantId), eq(leaveTypes.code, input.code), isNull(leaveTypes.deletedAt)))
    .limit(1);
  if (clash && clash.id !== id) throw new ConflictError(`A leave type with code "${input.code}" already exists`);

  const values = {
    ...input,
    description: input.description ?? null,
    annualQuota: String(input.annualQuota),
    accrualPerMonth: String(input.accrualPerMonth),
    maxCarryForwardDays: String(input.maxCarryForwardDays),
    tenantId,
    updatedBy: userId,
    updatedAt: new Date(),
  };

  if (id) {
    /*
     * Editing a policy changes what happens from now on. Balances already
     * credited and requests already approved keep their figures — the ledger is
     * append-only and a request froze its cost when it was raised.
     */
    const [row] = await db
      .update(leaveTypes)
      .set(values)
      .where(and(eq(leaveTypes.tenantId, tenantId), eq(leaveTypes.id, id)))
      .returning();
    if (!row) throw new NotFoundError('Leave type');
    return row;
  }
  const [row] = await db
    .insert(leaveTypes)
    .values({ ...values, createdBy: userId })
    .returning();
  return row!;
}

/* ------------------------------------------------------------------ */
/* Balances and the ledger                                             */
/* ------------------------------------------------------------------ */

/** Free to spend today: everything credited, less what is gone or spoken for. */
export function availableOf(balance: {
  openingBalance: string;
  accrued: string;
  taken: string;
  encashed: string;
  adjusted: string;
  reserved: string;
}): number {
  return round2(
    num(balance.openingBalance) +
      num(balance.accrued) +
      num(balance.adjusted) -
      num(balance.taken) -
      num(balance.encashed) -
      num(balance.reserved),
  );
}

/** The balance row, created empty on first use so callers never deal with its absence. */
async function balanceRow(
  conn: DbLike,
  tenantId: string,
  employeeId: string,
  leaveTypeId: string,
  year: number,
  lock = false,
) {
  const where = and(
    eq(leaveBalances.tenantId, tenantId),
    eq(leaveBalances.employeeId, employeeId),
    eq(leaveBalances.leaveTypeId, leaveTypeId),
    eq(leaveBalances.year, year),
  );

  const base = conn.select().from(leaveBalances).where(where).limit(1);
  const [existing] = lock ? await base.for('update') : await base;
  if (existing) return existing;

  await conn
    .insert(leaveBalances)
    .values({ tenantId, employeeId, leaveTypeId, year })
    .onConflictDoNothing({ target: [leaveBalances.tenantId, leaveBalances.employeeId, leaveBalances.leaveTypeId, leaveBalances.year] });

  const retry = conn.select().from(leaveBalances).where(where).limit(1);
  const [created] = lock ? await retry.for('update') : await retry;
  return created!;
}

type LedgerColumn = 'openingBalance' | 'accrued' | 'taken' | 'encashed' | 'adjusted' | 'reserved';

/**
 * Moves a balance and records why, in one transaction.
 *
 * The balance row is locked first: two approvals landing together would
 * otherwise each read the same "before" figure and the second would overwrite
 * the first, handing out days nobody had.
 */
async function postLedger(
  conn: DbLike,
  args: {
    tenantId: string;
    employeeId: string;
    leaveTypeId: string;
    year: number;
    column: LedgerColumn;
    /** Signed, in the direction the column moves. */
    days: number;
    reason: (typeof leaveLedger.$inferInsert)['reason'];
    leaveRequestId?: string | null;
    notes?: string | null;
    userId: string | null;
  },
) {
  const balance = await balanceRow(conn, args.tenantId, args.employeeId, args.leaveTypeId, args.year, true);

  const updated = { ...balance, [args.column]: String(round2(num(balance[args.column]) + args.days)) };
  const after = availableOf(updated);

  await conn
    .update(leaveBalances)
    .set({ [args.column]: updated[args.column], updatedBy: args.userId, updatedAt: new Date() })
    .where(eq(leaveBalances.id, balance.id));

  /*
   * The ledger records the movement as it affects the *available* figure, so a
   * row reading "-3.00, balance now 9.00" is true whichever column moved.
   */
  const signedForAvailable =
    args.column === 'taken' || args.column === 'encashed' || args.column === 'reserved' ? -args.days : args.days;

  await conn.insert(leaveLedger).values({
    tenantId: args.tenantId,
    employeeId: args.employeeId,
    leaveTypeId: args.leaveTypeId,
    year: args.year,
    reason: args.reason,
    days: String(round2(signedForAvailable)),
    balanceAfter: String(after),
    leaveRequestId: args.leaveRequestId ?? null,
    notes: args.notes ?? null,
    createdBy: args.userId,
  });

  return after;
}

export async function listBalances(tenantId: string, query: LeaveBalanceQuery) {
  const year = query.year ?? new Date().getFullYear();
  const conditions = [eq(leaveBalances.tenantId, tenantId), eq(leaveBalances.year, year)];
  if (query.employeeId) conditions.push(eq(leaveBalances.employeeId, query.employeeId));

  const rows = await db
    .select({
      id: leaveBalances.id,
      employeeId: leaveBalances.employeeId,
      employeeCode: employees.employeeCode,
      firstName: employees.firstName,
      lastName: employees.lastName,
      leaveTypeId: leaveBalances.leaveTypeId,
      leaveTypeCode: leaveTypes.code,
      leaveTypeName: leaveTypes.name,
      isPaid: leaveTypes.isPaid,
      year: leaveBalances.year,
      openingBalance: leaveBalances.openingBalance,
      accrued: leaveBalances.accrued,
      taken: leaveBalances.taken,
      encashed: leaveBalances.encashed,
      adjusted: leaveBalances.adjusted,
      reserved: leaveBalances.reserved,
    })
    .from(leaveBalances)
    .innerJoin(employees, eq(employees.id, leaveBalances.employeeId))
    .innerJoin(leaveTypes, eq(leaveTypes.id, leaveBalances.leaveTypeId))
    .where(and(...conditions))
    .orderBy(asc(employees.employeeCode), asc(leaveTypes.name));

  return { year, items: rows.map((r) => ({ ...r, available: availableOf(r) })) };
}

export async function listLedger(tenantId: string, employeeId: string, year: number) {
  return db
    .select({
      id: leaveLedger.id,
      leaveTypeId: leaveLedger.leaveTypeId,
      leaveTypeName: leaveTypes.name,
      reason: leaveLedger.reason,
      days: leaveLedger.days,
      balanceAfter: leaveLedger.balanceAfter,
      leaveRequestId: leaveLedger.leaveRequestId,
      notes: leaveLedger.notes,
      createdAt: leaveLedger.createdAt,
    })
    .from(leaveLedger)
    .innerJoin(leaveTypes, eq(leaveTypes.id, leaveLedger.leaveTypeId))
    .where(and(eq(leaveLedger.tenantId, tenantId), eq(leaveLedger.employeeId, employeeId), eq(leaveLedger.year, year)))
    .orderBy(desc(leaveLedger.createdAt));
}

export async function adjustBalance(tenantId: string, input: AdjustLeaveBalanceInput, userId: string | null) {
  return db.transaction(async (tx) => {
    await assertEmployee(tenantId, input.employeeId, tx);
    await getLeaveType(tenantId, input.leaveTypeId, tx);

    const after = await postLedger(tx, {
      tenantId,
      employeeId: input.employeeId,
      leaveTypeId: input.leaveTypeId,
      year: input.year,
      column: 'adjusted',
      days: input.days,
      reason: 'ADJUSTMENT',
      notes: input.notes,
      userId,
    });
    return { available: after };
  });
}

/* ------------------------------------------------------------------ */
/* Accrual                                                             */
/* ------------------------------------------------------------------ */

/**
 * Credits one month's accrual.
 *
 * Idempotent by the run table: a second attempt at the same month is refused
 * outright rather than quietly crediting everyone twice. Reversing a run is a
 * deliberate set of adjustments, not a button, because the days may already
 * have been spent.
 */
export async function runAccrual(tenantId: string, input: RunAccrualInput, userId: string | null) {
  return db.transaction(async (tx) => {
    const [already] = await tx
      .select({ runAt: leaveAccrualRuns.runAt, daysCredited: leaveAccrualRuns.daysCredited })
      .from(leaveAccrualRuns)
      .where(
        and(
          eq(leaveAccrualRuns.tenantId, tenantId),
          eq(leaveAccrualRuns.year, input.year),
          eq(leaveAccrualRuns.month, input.month),
        ),
      )
      .limit(1);
    if (already) {
      throw new ConflictError(
        `Accrual for ${input.month}/${input.year} was already run on ${already.runAt.toISOString().slice(0, 10)}, crediting ${already.daysCredited} days.`,
      );
    }

    const types = await tx
      .select()
      .from(leaveTypes)
      .where(
        and(
          eq(leaveTypes.tenantId, tenantId),
          eq(leaveTypes.isActive, true),
          eq(leaveTypes.accrualMethod, 'MONTHLY_ACCRUAL'),
          isNull(leaveTypes.deletedAt),
        ),
      );
    if (types.length === 0) throw new ConflictError('No leave types are set to accrue monthly.');

    const staff = await tx
      .select({
        id: employees.id,
        gender: employees.gender,
        joiningDate: employees.joiningDate,
        behaviour: employmentStatuses.behaviour,
      })
      .from(employees)
      .leftJoin(employmentStatuses, eq(employmentStatuses.id, employees.employmentStatusId))
      .where(and(eq(employees.tenantId, tenantId), isNull(employees.deletedAt)));

    // The last day of the month being accrued, used for both the service test
    // and the "did they join before the month ended" test.
    const monthEnd = new Date(Date.UTC(input.year, input.month, 0)).toISOString().slice(0, 10);

    let employeesCredited = 0;
    let daysCredited = 0;

    for (const person of staff) {
      if (person.behaviour === 'EXITED') continue;
      if (person.joiningDate && person.joiningDate > monthEnd) continue;

      let creditedThisPerson = false;
      for (const type of types) {
        if (!appliesToGender(type, person.gender)) continue;
        if (!hasServed(person.joiningDate, monthEnd, type.applicableAfterMonths)) continue;

        const perMonth = num(type.accrualPerMonth);
        if (perMonth <= 0) continue;

        /*
         * The annual quota caps the year, not the month. Crediting past it
         * would hand out entitlement the policy does not grant, however many
         * months are run.
         */
        const balance = await balanceRow(tx, tenantId, person.id, type.id, input.year, true);
        const quota = num(type.annualQuota);
        const alreadyAccrued = num(balance.accrued);
        const credit = quota > 0 ? Math.min(perMonth, round2(quota - alreadyAccrued)) : perMonth;
        if (credit <= 0) continue;

        await postLedger(tx, {
          tenantId,
          employeeId: person.id,
          leaveTypeId: type.id,
          year: input.year,
          column: 'accrued',
          days: credit,
          reason: 'ACCRUAL',
          notes: `Monthly accrual for ${String(input.month).padStart(2, '0')}/${input.year}`,
          userId,
        });
        daysCredited = round2(daysCredited + credit);
        creditedThisPerson = true;
      }
      if (creditedThisPerson) employeesCredited += 1;
    }

    const [run] = await tx
      .insert(leaveAccrualRuns)
      .values({
        tenantId,
        year: input.year,
        month: input.month,
        employeesCredited,
        daysCredited: String(daysCredited),
        runBy: userId,
      })
      .returning();

    return run!;
  });
}

export async function listAccrualRuns(tenantId: string) {
  return db
    .select()
    .from(leaveAccrualRuns)
    .where(eq(leaveAccrualRuns.tenantId, tenantId))
    .orderBy(desc(leaveAccrualRuns.year), desc(leaveAccrualRuns.month));
}

/* ------------------------------------------------------------------ */
/* Year-end carry-forward / lapse                                     */
/* ------------------------------------------------------------------ */

/**
 * Closes out a leave year: whatever is still available on each balance moves
 * to next year's opening balance, capped at that type's `maxCarryForwardDays`
 * when `carryForwardAllowed` is set — anything past the cap, or the whole
 * balance for a type that does not allow carry-forward at all, lapses.
 *
 * Idempotent by `leaveCarryForwardRuns`, same discipline as `runAccrual`: a
 * year can be closed exactly once, because the days it moves — onto next
 * year's balance, or off the books as lapsed — may already have been spent
 * or reported on by the time a mistake is noticed.
 */
export async function runCarryForward(tenantId: string, input: RunCarryForwardInput, userId: string | null) {
  return db.transaction(async (tx) => {
    const [already] = await tx
      .select({ runAt: leaveCarryForwardRuns.runAt, daysCarried: leaveCarryForwardRuns.daysCarried, daysLapsed: leaveCarryForwardRuns.daysLapsed })
      .from(leaveCarryForwardRuns)
      .where(and(eq(leaveCarryForwardRuns.tenantId, tenantId), eq(leaveCarryForwardRuns.fromYear, input.fromYear)))
      .limit(1);
    if (already) {
      throw new ConflictError(
        `${input.fromYear} was already closed out on ${already.runAt.toISOString().slice(0, 10)} — ${already.daysCarried} day(s) carried forward, ${already.daysLapsed} lapsed.`,
      );
    }

    const types = await tx
      .select()
      .from(leaveTypes)
      .where(and(eq(leaveTypes.tenantId, tenantId), isNull(leaveTypes.deletedAt)));
    const typeById = new Map(types.map((t) => [t.id, t]));

    const balancesForYear = await tx
      .select()
      .from(leaveBalances)
      .where(and(eq(leaveBalances.tenantId, tenantId), eq(leaveBalances.year, input.fromYear)));

    const toYear = input.fromYear + 1;
    let daysCarried = 0;
    let daysLapsed = 0;
    const employeesTouched = new Set<string>();

    for (const balance of balancesForYear) {
      const type = typeById.get(balance.leaveTypeId);
      if (!type) continue;

      const available = availableOf(balance);
      if (available <= 0) continue;

      const cap = type.carryForwardAllowed ? num(type.maxCarryForwardDays) : 0;
      // A cap of 0 with carry-forward allowed means "no numeric limit set" — the whole balance carries.
      const carry = type.carryForwardAllowed ? (cap > 0 ? Math.min(available, cap) : available) : 0;
      const lapse = round2(available - carry);

      if (carry > 0) {
        await postLedger(tx, {
          tenantId,
          employeeId: balance.employeeId,
          leaveTypeId: balance.leaveTypeId,
          year: toYear,
          column: 'openingBalance',
          days: carry,
          reason: 'CARRY_FORWARD',
          notes: `Carried forward from ${input.fromYear}`,
          userId,
        });
        daysCarried = round2(daysCarried + carry);
      }
      if (lapse > 0) {
        await postLedger(tx, {
          tenantId,
          employeeId: balance.employeeId,
          leaveTypeId: balance.leaveTypeId,
          year: input.fromYear,
          column: 'adjusted',
          days: -lapse,
          reason: 'LAPSED',
          notes: type.carryForwardAllowed ? `Exceeded the ${cap}-day carry-forward cap` : 'This leave type does not carry forward',
          userId,
        });
        daysLapsed = round2(daysLapsed + lapse);
      }
      employeesTouched.add(balance.employeeId);
    }

    const [run] = await tx
      .insert(leaveCarryForwardRuns)
      .values({
        tenantId,
        fromYear: input.fromYear,
        employeesProcessed: employeesTouched.size,
        daysCarried: String(daysCarried),
        daysLapsed: String(daysLapsed),
        runBy: userId,
      })
      .returning();

    return run!;
  });
}

export async function listCarryForwardRuns(tenantId: string) {
  return db
    .select()
    .from(leaveCarryForwardRuns)
    .where(eq(leaveCarryForwardRuns.tenantId, tenantId))
    .orderBy(desc(leaveCarryForwardRuns.fromYear));
}

function appliesToGender(type: { applicableGender: string }, gender: string | null): boolean {
  if (type.applicableGender === 'ANY') return true;
  // An employee with no gender recorded is not silently excluded from a gendered
  // type — they are included, and the data gap shows up as a question to answer
  // rather than as leave somebody never knew they were missing.
  if (!gender) return true;
  return gender.toUpperCase() === type.applicableGender;
}

function hasServed(joiningDate: string | null, asOf: string, months: number): boolean {
  if (months <= 0) return true;
  if (!joiningDate) return true;
  const eligible = new Date(`${joiningDate}T00:00:00Z`);
  eligible.setUTCMonth(eligible.getUTCMonth() + months);
  return eligible.toISOString().slice(0, 10) <= asOf;
}

/* ------------------------------------------------------------------ */
/* Working out what a request costs                                    */
/* ------------------------------------------------------------------ */

export interface LeaveDayBreakdown {
  leaveDate: string;
  dayPortion: 'FULL_DAY' | 'FIRST_HALF' | 'SECOND_HALF';
  days: number;
  excludedReason: string | null;
}

export interface LeaveCost {
  days: LeaveDayBreakdown[];
  totalDays: number;
  /** Weekly offs and holidays inside the range that were not charged. */
  excludedDays: number;
  /** Non-working days that *were* charged because the type sandwiches them. */
  sandwichedDays: number;
}

/**
 * Expands a request into the days it actually costs.
 *
 * Weekly offs and holidays inside the range are free unless the type applies
 * the sandwich rule, and even then only when they fall *between* leave days —
 * a request that merely starts on the Monday after a Sunday has not sandwiched
 * anything.
 */
export async function calculateLeaveCost(
  tenantId: string,
  employeeId: string,
  type: LeaveTypeRow,
  fromDate: string,
  toDate: string,
  fromPortion: 'FULL_DAY' | 'FIRST_HALF' | 'SECOND_HALF',
  toPortion: 'FULL_DAY' | 'FIRST_HALF' | 'SECOND_HALF',
  conn: DbLike = db,
): Promise<LeaveCost> {
  const dates = datesBetween(fromDate, toDate);
  const holidays = await holidayMap(tenantId, fromDate, toDate, conn);

  // Resolved per date because an employee can change shift mid-range, and the
  // weekly-off pattern travels with the shift.
  const nonWorking = new Map<string, string>();
  for (const date of dates) {
    const holidayName = holidays.get(date);
    if (holidayName) {
      nonWorking.set(date, `Holiday: ${holidayName}`);
      continue;
    }
    const shift = await getShiftOnDate(tenantId, employeeId, date, conn);
    if (shift && isWeeklyOff(shift, date)) nonWorking.set(date, 'Weekly off');
  }

  const workingDates = dates.filter((d) => !nonWorking.has(d));
  const firstWorking = workingDates[0];
  const lastWorking = workingDates[workingDates.length - 1];

  const out: LeaveDayBreakdown[] = [];
  let totalDays = 0;
  let excludedDays = 0;
  let sandwichedDays = 0;

  for (const date of dates) {
    const reason = nonWorking.get(date);
    if (reason) {
      // Sandwiched only when it sits strictly between the first and last day
      // actually taken as leave.
      const sandwiched =
        type.sandwichWeeklyOff && firstWorking !== undefined && lastWorking !== undefined && date > firstWorking && date < lastWorking;
      if (sandwiched) {
        out.push({ leaveDate: date, dayPortion: 'FULL_DAY', days: 1, excludedReason: `${reason} (sandwiched)` });
        totalDays = round2(totalDays + 1);
        sandwichedDays += 1;
      } else {
        out.push({ leaveDate: date, dayPortion: 'FULL_DAY', days: 0, excludedReason: reason });
        excludedDays += 1;
      }
      continue;
    }

    // Half days apply only to the first and last day actually taken.
    let portion: 'FULL_DAY' | 'FIRST_HALF' | 'SECOND_HALF' = 'FULL_DAY';
    if (date === firstWorking && fromPortion !== 'FULL_DAY') portion = fromPortion;
    else if (date === lastWorking && toPortion !== 'FULL_DAY') portion = toPortion;

    const days = portion === 'FULL_DAY' ? 1 : 0.5;
    out.push({ leaveDate: date, dayPortion: portion, days, excludedReason: null });
    totalDays = round2(totalDays + days);
  }

  return { days: out, totalDays, excludedDays, sandwichedDays };
}

/** The cost of a request, plus whether the policy actually allows it. */
export async function previewLeave(tenantId: string, input: CreateLeaveRequestInput) {
  const type = await getLeaveType(tenantId, input.leaveTypeId);
  const employee = await assertEmployee(tenantId, input.employeeId);

  const cost = await calculateLeaveCost(
    tenantId,
    input.employeeId,
    type,
    input.fromDate,
    input.toDate,
    input.fromPortion,
    input.toPortion,
  );

  const year = Number(input.fromDate.slice(0, 4));
  const balance = await balanceRow(db, tenantId, input.employeeId, input.leaveTypeId, year);
  const available = availableOf(balance);

  return {
    ...cost,
    available,
    year,
    leaveTypeName: type.name,
    isPaid: type.isPaid,
    /* Warnings, not refusals — the caller decides whether to submit anyway, and
       the same rules are enforced for real on the way in. */
    violations: policyViolations(type, cost, available, employee, input, await applicableLeaveTypeIds(tenantId, employee)),
  };
}

function policyViolations(
  type: LeaveTypeRow,
  cost: LeaveCost,
  available: number,
  employee: { gender: string | null; joiningDate: string | null },
  input: CreateLeaveRequestInput,
  allowedTypeIds: Set<string> | null,
): string[] {
  const out: string[] = [];

  if (allowedTypeIds && !allowedTypeIds.has(type.id)) {
    out.push(`${type.name} is not part of this employee's leave policy.`);
  }
  if (cost.totalDays <= 0) {
    out.push('Those dates are all weekly offs or holidays, so there is no leave to take.');
  }
  if (!type.allowHalfDay && (input.fromPortion !== 'FULL_DAY' || input.toPortion !== 'FULL_DAY')) {
    out.push(`${type.name} cannot be taken as a half day.`);
  }
  if (type.maxConsecutiveDays > 0 && cost.totalDays > type.maxConsecutiveDays) {
    out.push(`${type.name} allows at most ${type.maxConsecutiveDays} consecutive days; this is ${cost.totalDays}.`);
  }
  if (type.minNoticeDays > 0) {
    const noticeGiven = Math.floor((Date.parse(input.fromDate) - Date.now()) / 86_400_000);
    if (noticeGiven < type.minNoticeDays) {
      out.push(`${type.name} needs ${type.minNoticeDays} days' notice; this gives ${Math.max(0, noticeGiven)}.`);
    }
  }
  if (!appliesToGender(type, employee.gender)) {
    out.push(`${type.name} does not apply to this employee.`);
  }
  if (!hasServed(employee.joiningDate, input.fromDate, type.applicableAfterMonths)) {
    out.push(`${type.name} becomes available after ${type.applicableAfterMonths} months of service.`);
  }
  if (!type.allowNegativeBalance && cost.totalDays > available) {
    out.push(`Only ${available} day(s) available; this request needs ${cost.totalDays}.`);
  }
  if (type.requiresDocument && !input.documentId) {
    out.push(`${type.name} requires a supporting document.`);
  }
  return out;
}

async function assertEmployee(tenantId: string, employeeId: string, conn: DbLike = db) {
  const [row] = await conn
    .select({
      id: employees.id,
      employeeCode: employees.employeeCode,
      firstName: employees.firstName,
      lastName: employees.lastName,
      gender: employees.gender,
      joiningDate: employees.joiningDate,
      employeeCategoryId: employees.employeeCategoryId,
      gradeId: employees.gradeId,
    })
    .from(employees)
    .where(and(eq(employees.tenantId, tenantId), eq(employees.id, employeeId), isNull(employees.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Employee');
  return row;
}

/**
 * Which leave types this employee's policy grants — `null` means "no
 * restriction" (either no policy has been configured for this tenant at all,
 * the pre-policy default everyone already gets, or the employee matches a
 * universal policy). An empty `Set` means policies exist and none of them
 * cover this employee — a deliberate configuration a tenant made, not a bug,
 * so it genuinely blocks rather than silently falling back.
 */
async function applicableLeaveTypeIds(
  tenantId: string,
  employee: { employeeCategoryId: string | null; gradeId: string | null },
  conn: DbLike = db,
): Promise<Set<string> | null> {
  const allPolicies = await conn
    .select({ id: leavePolicies.id, employeeCategoryId: leavePolicies.employeeCategoryId, gradeId: leavePolicies.gradeId })
    .from(leavePolicies)
    .where(and(eq(leavePolicies.tenantId, tenantId), eq(leavePolicies.isActive, true), isNull(leavePolicies.deletedAt)));
  if (allPolicies.length === 0) return null;

  const matching = allPolicies.filter((p) => {
    const categoryMatches = p.employeeCategoryId === null || p.employeeCategoryId === employee.employeeCategoryId;
    const gradeMatches = p.gradeId === null || p.gradeId === employee.gradeId;
    // A universal policy (both null) always matches; a scoped one needs the dimension it scopes on to match.
    return (p.employeeCategoryId === null && p.gradeId === null) || (categoryMatches && gradeMatches && (p.employeeCategoryId !== null || p.gradeId !== null));
  });
  if (matching.length === 0) return new Set();

  const items = await conn
    .select({ leaveTypeId: leavePolicyItems.leaveTypeId })
    .from(leavePolicyItems)
    .where(
      and(
        eq(leavePolicyItems.tenantId, tenantId),
        or(...matching.map((p) => eq(leavePolicyItems.policyId, p.id)))!,
      ),
    );
  return new Set(items.map((i) => i.leaveTypeId));
}

/* ------------------------------------------------------------------ */
/* Requests                                                            */
/* ------------------------------------------------------------------ */

export async function listLeaveRequests(tenantId: string, query: LeaveListQuery) {
  const conditions = [eq(leaveRequests.tenantId, tenantId), isNull(leaveRequests.deletedAt)];
  if (query.employeeId) conditions.push(eq(leaveRequests.employeeId, query.employeeId));
  if (query.leaveTypeId) conditions.push(eq(leaveRequests.leaveTypeId, query.leaveTypeId));
  if (query.status) conditions.push(eq(leaveRequests.status, query.status));
  if (query.fromDate) conditions.push(gte(leaveRequests.toDate, query.fromDate));
  if (query.toDate) conditions.push(lte(leaveRequests.fromDate, query.toDate));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: leaveRequests.id,
        documentNumber: leaveRequests.documentNumber,
        employeeId: leaveRequests.employeeId,
        employeeCode: employees.employeeCode,
        firstName: employees.firstName,
        lastName: employees.lastName,
        leaveTypeId: leaveRequests.leaveTypeId,
        leaveTypeName: leaveTypes.name,
        isPaid: leaveTypes.isPaid,
        fromDate: leaveRequests.fromDate,
        toDate: leaveRequests.toDate,
        fromPortion: leaveRequests.fromPortion,
        toPortion: leaveRequests.toPortion,
        totalDays: leaveRequests.totalDays,
        reason: leaveRequests.reason,
        balanceAtRequest: leaveRequests.balanceAtRequest,
        status: leaveRequests.status,
        decidedAt: leaveRequests.decidedAt,
        decisionRemarks: leaveRequests.decisionRemarks,
        createdAt: leaveRequests.createdAt,
      })
      .from(leaveRequests)
      .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .where(where)
      .orderBy(desc(leaveRequests.fromDate), desc(leaveRequests.createdAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(leaveRequests).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getLeaveRequest(tenantId: string, id: string) {
  const [request] = await db
    .select()
    .from(leaveRequests)
    .where(and(eq(leaveRequests.tenantId, tenantId), eq(leaveRequests.id, id), isNull(leaveRequests.deletedAt)))
    .limit(1);
  if (!request) throw new NotFoundError('Leave request');

  const days = await db
    .select()
    .from(leaveRequestDays)
    .where(eq(leaveRequestDays.leaveRequestId, id))
    .orderBy(asc(leaveRequestDays.leaveDate));

  return { ...request, days };
}

/**
 * Raises a leave request.
 *
 * The days are reserved here, not at approval. Two overlapping requests that
 * each looked affordable on its own would otherwise both be approvable, and the
 * balance would go negative on a policy that forbids it.
 */
export async function createLeaveRequest(tenantId: string, input: CreateLeaveRequestInput, userId: string | null) {
  return db.transaction(async (tx) => {
    const employee = await assertEmployee(tenantId, input.employeeId, tx);
    const type = await getLeaveType(tenantId, input.leaveTypeId, tx);

    const [clash] = await tx
      .select({ documentNumber: leaveRequests.documentNumber, fromDate: leaveRequests.fromDate })
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.tenantId, tenantId),
          eq(leaveRequests.employeeId, input.employeeId),
          isNull(leaveRequests.deletedAt),
          or(eq(leaveRequests.status, 'PENDING'), eq(leaveRequests.status, 'APPROVED')),
          lte(leaveRequests.fromDate, input.toDate),
          gte(leaveRequests.toDate, input.fromDate),
        ),
      )
      .limit(1);
    if (clash) throw new ConflictError(`${clash.documentNumber} already covers those dates (from ${clash.fromDate}).`);

    const cost = await calculateLeaveCost(
      tenantId,
      input.employeeId,
      type,
      input.fromDate,
      input.toDate,
      input.fromPortion,
      input.toPortion,
      tx,
    );

    const year = Number(input.fromDate.slice(0, 4));
    const balance = await balanceRow(tx, tenantId, input.employeeId, input.leaveTypeId, year, true);
    const available = availableOf(balance);

    const violations = policyViolations(type, cost, available, employee, input, await applicableLeaveTypeIds(tenantId, employee, tx));
    if (violations.length > 0) throw new ConflictError(violations.join(' '));

    const documentNumber = await nextDocumentNumber(tx, tenantId, 'LEAVE_REQUEST');

    const [request] = await tx
      .insert(leaveRequests)
      .values({
        tenantId,
        employeeId: input.employeeId,
        leaveTypeId: input.leaveTypeId,
        documentNumber,
        fromDate: input.fromDate,
        toDate: input.toDate,
        fromPortion: input.fromPortion,
        toPortion: input.toPortion,
        totalDays: String(cost.totalDays),
        reason: input.reason,
        documentId: input.documentId ?? null,
        balanceAtRequest: String(available),
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();

    await tx.insert(leaveRequestDays).values(
      cost.days.map((d) => ({
        tenantId,
        leaveRequestId: request!.id,
        leaveDate: d.leaveDate,
        dayPortion: d.dayPortion,
        days: String(d.days),
        excludedReason: d.excludedReason,
      })),
    );

    await postLedger(tx, {
      tenantId,
      employeeId: input.employeeId,
      leaveTypeId: input.leaveTypeId,
      year,
      column: 'reserved',
      days: cost.totalDays,
      reason: 'LEAVE_APPROVED',
      leaveRequestId: request!.id,
      notes: `Reserved by ${documentNumber}, awaiting approval`,
      userId,
    });

    return { ...request!, days: cost.days };
  });
}

/**
 * Decides a leave request.
 *
 * Approving moves the days from reserved to taken and marks the register.
 * Rejecting releases the reservation. Either way the ledger gains a row saying
 * which happened — a balance that returns to where it started still needs to
 * show why it moved and came back.
 */
export async function decideLeaveRequest(
  tenantId: string,
  id: string,
  input: DecideLeaveInput,
  userId: string | null,
) {
  return db.transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(leaveRequests)
      .where(and(eq(leaveRequests.tenantId, tenantId), eq(leaveRequests.id, id), isNull(leaveRequests.deletedAt)))
      .limit(1)
      .for('update');
    if (!request) throw new NotFoundError('Leave request');
    if (request.status !== 'PENDING') throw new ConflictError(`That request has already been ${request.status.toLowerCase()}.`);

    const year = Number(request.fromDate.slice(0, 4));
    const total = num(request.totalDays);

    // The reservation is released either way; what differs is whether the days
    // are then spent.
    await postLedger(tx, {
      tenantId,
      employeeId: request.employeeId,
      leaveTypeId: request.leaveTypeId,
      year,
      column: 'reserved',
      days: -total,
      reason: input.decision === 'APPROVED' ? 'LEAVE_APPROVED' : 'LEAVE_CANCELLED',
      leaveRequestId: request.id,
      notes: `Reservation released on ${input.decision.toLowerCase()} of ${request.documentNumber}`,
      userId,
    });

    let daysApplied = 0;
    if (input.decision === 'APPROVED') {
      const days = await tx
        .select()
        .from(leaveRequestDays)
        .where(eq(leaveRequestDays.leaveRequestId, request.id))
        .orderBy(asc(leaveRequestDays.leaveDate));

      const chargeable = days.filter((d) => num(d.days) > 0);
      for (const day of chargeable) await assertPeriodOpen(tenantId, day.leaveDate, tx);

      for (const day of chargeable) {
        const shift = await getShiftOnDate(tenantId, request.employeeId, day.leaveDate, tx);
        // A half day of leave leaves the other half to be worked, so the day is
        // marked HALF_DAY and the register grades the worked half as usual.
        const status = num(day.days) >= 1 ? 'ON_LEAVE' : 'HALF_DAY';
        const graded = gradeDay(status, shift, day.leaveDate, null, null);

        const [existing] = await tx
          .select({ id: attendance.id, isLocked: attendance.isLocked })
          .from(attendance)
          .where(
            and(
              eq(attendance.tenantId, tenantId),
              eq(attendance.employeeId, request.employeeId),
              eq(attendance.attendanceDate, day.leaveDate),
              isNull(attendance.deletedAt),
            ),
          )
          .limit(1);
        if (existing?.isLocked) {
          throw new ConflictError(`${day.leaveDate} is locked. Reopen the period before approving this request.`);
        }

        const values = {
          tenantId,
          employeeId: request.employeeId,
          attendanceDate: day.leaveDate,
          shiftId: shift?.id ?? null,
          shiftCode: shift?.code ?? null,
          shiftStartTime: shift?.startTime ?? null,
          shiftEndTime: shift?.endTime ?? null,
          status: graded.status,
          source: 'SYSTEM' as const,
          payableDays: graded.payableDays,
          remarks: `Leave — ${request.documentNumber}`,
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

      await postLedger(tx, {
        tenantId,
        employeeId: request.employeeId,
        leaveTypeId: request.leaveTypeId,
        year,
        column: 'taken',
        days: total,
        reason: 'LEAVE_APPROVED',
        leaveRequestId: request.id,
        notes: `${request.documentNumber} approved`,
        userId,
      });
    }

    const [updated] = await tx
      .update(leaveRequests)
      .set({
        status: input.decision,
        decidedBy: userId,
        decidedAt: new Date(),
        decisionRemarks: input.decisionRemarks ?? null,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(leaveRequests.id, id))
      .returning();

    return { ...updated!, daysApplied };
  });
}

/** Withdraws a request that has not been decided, releasing its reservation. */
export async function cancelLeaveRequest(tenantId: string, id: string, userId: string | null) {
  return db.transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(leaveRequests)
      .where(and(eq(leaveRequests.tenantId, tenantId), eq(leaveRequests.id, id), isNull(leaveRequests.deletedAt)))
      .limit(1)
      .for('update');
    if (!request) throw new NotFoundError('Leave request');
    if (request.status !== 'PENDING') {
      throw new ConflictError(
        `${request.documentNumber} has already been ${request.status.toLowerCase()} and can no longer be withdrawn.`,
      );
    }

    await postLedger(tx, {
      tenantId,
      employeeId: request.employeeId,
      leaveTypeId: request.leaveTypeId,
      year: Number(request.fromDate.slice(0, 4)),
      column: 'reserved',
      days: -num(request.totalDays),
      reason: 'LEAVE_CANCELLED',
      leaveRequestId: request.id,
      notes: `${request.documentNumber} withdrawn`,
      userId,
    });

    const [updated] = await tx
      .update(leaveRequests)
      .set({ status: 'CANCELLED', updatedBy: userId, updatedAt: new Date() })
      .where(eq(leaveRequests.id, id))
      .returning();
    return updated!;
  });
}

/* ------------------------------------------------------------------ */
/* Leave Policy                                                        */
/* ------------------------------------------------------------------ */

export async function listLeavePolicies(tenantId: string) {
  const policies = await db
    .select()
    .from(leavePolicies)
    .where(and(eq(leavePolicies.tenantId, tenantId), isNull(leavePolicies.deletedAt)))
    .orderBy(asc(leavePolicies.name));

  const items = await db
    .select({ policyId: leavePolicyItems.policyId, leaveTypeId: leavePolicyItems.leaveTypeId, leaveTypeName: leaveTypes.name })
    .from(leavePolicyItems)
    .innerJoin(leaveTypes, eq(leaveTypes.id, leavePolicyItems.leaveTypeId))
    .where(eq(leavePolicyItems.tenantId, tenantId));

  const itemsByPolicy = new Map<string, Array<{ leaveTypeId: string; leaveTypeName: string }>>();
  for (const item of items) {
    const list = itemsByPolicy.get(item.policyId) ?? [];
    list.push({ leaveTypeId: item.leaveTypeId, leaveTypeName: item.leaveTypeName });
    itemsByPolicy.set(item.policyId, list);
  }

  return policies.map((p) => ({ ...p, leaveTypes: itemsByPolicy.get(p.id) ?? [] }));
}

async function getLeavePolicyById(tenantId: string, id: string) {
  const [row] = await db
    .select()
    .from(leavePolicies)
    .where(and(eq(leavePolicies.id, id), eq(leavePolicies.tenantId, tenantId), isNull(leavePolicies.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Leave policy');
  return row;
}

/** Same [id, table, label] tenant-ownership pattern as `employee.service.ts`'s `assertEmployeeMastersBelongToTenant` — a foreign-key violation alone would only catch an id that doesn't exist anywhere, not one that belongs to a different tenant. */
async function assertLeavePolicyMastersBelongToTenant(tenantId: string, input: LeavePolicyInput, conn: DbLike = db) {
  const checks: Array<[string | null | undefined, typeof employeeCategories | typeof grades, string]> = [
    [input.employeeCategoryId, employeeCategories, 'employee category'],
    [input.gradeId, grades, 'grade'],
  ];
  for (const [id, table, label] of checks) {
    if (!id) continue;
    const [row] = await conn.select({ id: table.id }).from(table).where(and(eq(table.id, id), eq(table.tenantId, tenantId), isNull(table.deletedAt))).limit(1);
    if (!row) throw new ConflictError(`That ${label} does not exist`);
  }
}

export async function createLeavePolicy(tenantId: string, input: LeavePolicyInput, userId: string | null) {
  await assertLeavePolicyMastersBelongToTenant(tenantId, input);
  return db.transaction(async (tx) => {
    const [policy] = await tx
      .insert(leavePolicies)
      .values({
        tenantId,
        name: input.name,
        description: input.description ?? null,
        employeeCategoryId: input.employeeCategoryId ?? null,
        gradeId: input.gradeId ?? null,
        isActive: input.isActive,
        createdBy: userId,
      })
      .returning();
    await tx.insert(leavePolicyItems).values(input.leaveTypeIds.map((leaveTypeId) => ({ tenantId, policyId: policy!.id, leaveTypeId })));
    return policy!;
  });
}

export async function updateLeavePolicy(tenantId: string, id: string, input: LeavePolicyInput, userId: string | null) {
  await getLeavePolicyById(tenantId, id);
  await assertLeavePolicyMastersBelongToTenant(tenantId, input);
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(leavePolicies)
      .set({
        name: input.name,
        description: input.description ?? null,
        employeeCategoryId: input.employeeCategoryId ?? null,
        gradeId: input.gradeId ?? null,
        isActive: input.isActive,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(and(eq(leavePolicies.id, id), eq(leavePolicies.tenantId, tenantId)))
      .returning();

    // The whole membership list is replaced rather than diffed — a policy's list is short, and this keeps the write simple and always correct.
    await tx.delete(leavePolicyItems).where(and(eq(leavePolicyItems.tenantId, tenantId), eq(leavePolicyItems.policyId, id)));
    await tx.insert(leavePolicyItems).values(input.leaveTypeIds.map((leaveTypeId) => ({ tenantId, policyId: id, leaveTypeId })));

    return updated!;
  });
}

export async function deleteLeavePolicy(tenantId: string, id: string, userId: string | null) {
  const existing = await getLeavePolicyById(tenantId, id);
  await db
    .update(leavePolicies)
    .set({ deletedAt: new Date(), updatedBy: userId, updatedAt: new Date() })
    .where(and(eq(leavePolicies.id, id), eq(leavePolicies.tenantId, tenantId)));
  return existing;
}

/** Which leave types an employee may apply for, for the Apply-for-Leave dialog — the same rule `policyViolations` enforces server-side, just surfaced ahead of submission instead of only rejecting it after. */
export async function listApplicableLeaveTypesForEmployee(tenantId: string, employeeId: string) {
  const employee = await assertEmployee(tenantId, employeeId);
  const allowed = await applicableLeaveTypeIds(tenantId, employee);

  const types = await db
    .select()
    .from(leaveTypes)
    .where(and(eq(leaveTypes.tenantId, tenantId), eq(leaveTypes.isActive, true), isNull(leaveTypes.deletedAt)));

  return allowed === null ? types : types.filter((t) => allowed.has(t.id));
}
