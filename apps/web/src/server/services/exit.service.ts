import { and, asc, count, desc, eq, isNull, sql } from 'drizzle-orm';
import type {
  AddClearanceItemInput,
  ApproveFnfInput,
  ComputeFnfInput,
  CreateExitInput,
  DecideClearanceInput,
  ExitListQuery,
  UpdateExitInput,
} from '@pon/shared';

import {
  db,
  employeeExits,
  employeeLoans,
  employees,
  employmentStatuses,
  exitClearanceItems,
  fnfItems,
  fullAndFinalSettlements,
  leaveBalances,
  leaveTypes,
  loanRepayments,
  payrollRuns,
  payslips,
  reimbursementClaims,
  designations,
  salaryStructureItems,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { nextDocumentNumber, type DbLike } from './number-series.service';
import { getStructureOnDate } from './salary-structure.service';
import { availableOf } from './leave.service';
import { recomputeLoanBalance } from './loan.service';
import { datesBetween } from './shift.service';

/**
 * Exit and full-and-final settlement (spec §42–44).
 *
 * The settlement reconciles every other part of the module at once: salary for
 * days worked since the last payroll run, leave encashed at whatever the ledger
 * says is available, loans recovered at whatever the repayment trail says is
 * outstanding, claims approved but never paid, and notice pay recovered when
 * notice was not served.
 *
 * It is computed on demand and frozen on approval. Nothing is read back through
 * a master afterwards, so a settlement paid in March still reconciles when the
 * leave policy and the salary structure have both moved on.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/* ------------------------------------------------------------------ */
/* Exits                                                               */
/* ------------------------------------------------------------------ */

export async function listExits(tenantId: string, query: ExitListQuery) {
  const conditions = [eq(employeeExits.tenantId, tenantId), isNull(employeeExits.deletedAt)];
  if (query.employeeId) conditions.push(eq(employeeExits.employeeId, query.employeeId));
  if (query.status) conditions.push(eq(employeeExits.status, query.status));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: employeeExits.id,
        employeeId: employeeExits.employeeId,
        employeeCode: employees.employeeCode,
        firstName: employees.firstName,
        lastName: employees.lastName,
        designation: designations.name,
        joiningDate: employees.joiningDate,
        noticeDate: employeeExits.noticeDate,
        lastWorkingDate: employeeExits.lastWorkingDate,
        noticeDaysRequired: employeeExits.noticeDaysRequired,
        noticeDaysServed: employeeExits.noticeDaysServed,
        noticeShortfallWaived: employeeExits.noticeShortfallWaived,
        status: employeeExits.status,
        remarks: employeeExits.remarks,
        createdAt: employeeExits.createdAt,
      })
      .from(employeeExits)
      .innerJoin(employees, eq(employees.id, employeeExits.employeeId))
      .leftJoin(designations, eq(designations.id, employees.designationId))
      .where(where)
      .orderBy(desc(employeeExits.lastWorkingDate))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(employeeExits).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getExit(tenantId: string, id: string, conn: DbLike = db) {
  const [exit] = await conn
    .select()
    .from(employeeExits)
    .where(and(eq(employeeExits.tenantId, tenantId), eq(employeeExits.id, id), isNull(employeeExits.deletedAt)))
    .limit(1);
  if (!exit) throw new NotFoundError('Exit');

  const [clearance, settlements] = await Promise.all([
    conn.select().from(exitClearanceItems).where(eq(exitClearanceItems.exitId, id)).orderBy(asc(exitClearanceItems.department)),
    conn
      .select()
      .from(fullAndFinalSettlements)
      .where(and(eq(fullAndFinalSettlements.exitId, id), isNull(fullAndFinalSettlements.deletedAt)))
      .orderBy(desc(fullAndFinalSettlements.createdAt)),
  ]);

  return { ...exit, clearance, settlement: settlements.find((s) => s.status !== 'CANCELLED') ?? null };
}

/** Whole days between two dates, inclusive of neither end. */
function daysBetween(from: string, to: string): number {
  return Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000));
}

export async function createExit(tenantId: string, input: CreateExitInput, userId: string | null) {
  return db.transaction(async (tx) => {
    const [employee] = await tx
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.tenantId, tenantId), eq(employees.id, input.employeeId), isNull(employees.deletedAt)))
      .limit(1);
    if (!employee) throw new NotFoundError('Employee');

    const [existing] = await tx
      .select({ id: employeeExits.id, status: employeeExits.status })
      .from(employeeExits)
      .where(
        and(
          eq(employeeExits.tenantId, tenantId),
          eq(employeeExits.employeeId, input.employeeId),
          sql`${employeeExits.status} <> 'CANCELLED'`,
          isNull(employeeExits.deletedAt),
        ),
      )
      .limit(1);
    if (existing) throw new ConflictError(`This employee already has an exit in progress (${existing.status.toLowerCase()}).`);

    // Notice served is the gap actually worked, which is what the shortfall —
    // and therefore any recovery — is measured against.
    const noticeDaysServed = daysBetween(input.noticeDate, input.lastWorkingDate);

    const [exit] = await tx
      .insert(employeeExits)
      .values({
        tenantId,
        employeeId: input.employeeId,
        exitTypeId: input.exitTypeId ?? null,
        exitReasonId: input.exitReasonId ?? null,
        noticeDate: input.noticeDate,
        lastWorkingDate: input.lastWorkingDate,
        noticeDaysRequired: input.noticeDaysRequired,
        noticeDaysServed,
        noticeShortfallWaived: input.noticeShortfallWaived,
        remarks: input.remarks ?? null,
        status: input.clearanceDepartments.length > 0 ? 'IN_CLEARANCE' : 'INITIATED',
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();

    if (input.clearanceDepartments.length > 0) {
      await tx.insert(exitClearanceItems).values(
        input.clearanceDepartments.map((department) => ({ tenantId, exitId: exit!.id, department })),
      );
    }

    return exit!;
  });
}

export async function updateExit(tenantId: string, id: string, input: UpdateExitInput, userId: string | null) {
  return db.transaction(async (tx) => {
    const [exit] = await tx
      .select()
      .from(employeeExits)
      .where(and(eq(employeeExits.tenantId, tenantId), eq(employeeExits.id, id), isNull(employeeExits.deletedAt)))
      .limit(1)
      .for('update');
    if (!exit) throw new NotFoundError('Exit');
    if (exit.status === 'SETTLED') throw new ConflictError('This exit has been settled and can no longer be changed.');

    const lastWorkingDate = input.lastWorkingDate ?? exit.lastWorkingDate;
    const [row] = await tx
      .update(employeeExits)
      .set({
        ...input,
        lastWorkingDate,
        // Kept in step with the dates rather than left stale, since the notice
        // recovery is computed from it.
        noticeDaysServed: daysBetween(exit.noticeDate, lastWorkingDate),
        exitTypeId: input.exitTypeId === undefined ? exit.exitTypeId : (input.exitTypeId ?? null),
        exitReasonId: input.exitReasonId === undefined ? exit.exitReasonId : (input.exitReasonId ?? null),
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(employeeExits.id, id))
      .returning();
    return row!;
  });
}

export async function cancelExit(tenantId: string, id: string, userId: string | null) {
  return db.transaction(async (tx) => {
    const exit = await getExit(tenantId, id, tx);
    if (exit.status === 'SETTLED') throw new ConflictError('A settled exit cannot be cancelled.');
    if (exit.settlement && exit.settlement.status === 'PAID') {
      throw new ConflictError('The settlement has been paid; this exit cannot be cancelled.');
    }

    const [row] = await tx
      .update(employeeExits)
      .set({ status: 'CANCELLED', updatedBy: userId, updatedAt: new Date() })
      .where(eq(employeeExits.id, id))
      .returning();
    return row!;
  });
}

/* ------------------------------------------------------------------ */
/* Clearance                                                           */
/* ------------------------------------------------------------------ */

export async function addClearanceItem(tenantId: string, exitId: string, input: AddClearanceItemInput) {
  await getExit(tenantId, exitId);
  const [row] = await db
    .insert(exitClearanceItems)
    .values({ tenantId, exitId, department: input.department, description: input.description ?? null })
    .onConflictDoNothing({ target: [exitClearanceItems.exitId, exitClearanceItems.department] })
    .returning();
  if (!row) throw new ConflictError(`${input.department} is already on the clearance list.`);
  return row;
}

/**
 * Records a department's decision.
 *
 * The exit moves to CLEARED only when every item is cleared — which is what
 * stops a settlement being paid while somebody still has the laptop.
 */
export async function decideClearance(
  tenantId: string,
  exitId: string,
  itemId: string,
  input: DecideClearanceInput,
  userId: string | null,
) {
  return db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(exitClearanceItems)
      .where(and(eq(exitClearanceItems.tenantId, tenantId), eq(exitClearanceItems.id, itemId), eq(exitClearanceItems.exitId, exitId)))
      .limit(1);
    if (!item) throw new NotFoundError('Clearance item');

    await tx
      .update(exitClearanceItems)
      .set({
        status: input.status,
        remarks: input.remarks ?? null,
        recoveryAmount: String(input.recoveryAmount),
        clearedBy: input.status === 'CLEARED' ? userId : null,
        clearedAt: input.status === 'CLEARED' ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(exitClearanceItems.id, itemId));

    const remaining = await tx
      .select({ status: exitClearanceItems.status })
      .from(exitClearanceItems)
      .where(eq(exitClearanceItems.exitId, exitId));

    const allCleared = remaining.length > 0 && remaining.every((r) => r.status === 'CLEARED');
    const [exit] = await tx.select({ status: employeeExits.status }).from(employeeExits).where(eq(employeeExits.id, exitId)).limit(1);

    // Only moved while the exit is still working through clearance — a settled
    // exit is not dragged backwards by a late edit to a clearance note.
    if (exit && (exit.status === 'INITIATED' || exit.status === 'IN_CLEARANCE' || exit.status === 'CLEARED')) {
      await tx
        .update(employeeExits)
        .set({ status: allCleared ? 'CLEARED' : 'IN_CLEARANCE', updatedBy: userId, updatedAt: new Date() })
        .where(eq(employeeExits.id, exitId));
    }

    return { itemId, allCleared };
  });
}

/* ------------------------------------------------------------------ */
/* The settlement                                                      */
/* ------------------------------------------------------------------ */

/**
 * The day after the last day already paid by a payroll run.
 *
 * Salary in the settlement covers only what payroll has not already paid, so a
 * run that has closed the month leaves nothing to settle for it.
 */
async function firstUnpaidDate(tenantId: string, employeeId: string, joiningDate: string | null, conn: DbLike) {
  const [lastPaid] = await conn
    .select({ periodEnd: payrollRuns.periodEnd })
    .from(payslips)
    .innerJoin(payrollRuns, eq(payrollRuns.id, payslips.payrollRunId))
    .where(
      and(
        eq(payslips.tenantId, tenantId),
        eq(payslips.employeeId, employeeId),
        sql`${payrollRuns.status} in ('APPROVED', 'PAID')`,
      ),
    )
    .orderBy(desc(payrollRuns.periodEnd))
    .limit(1);

  if (!lastPaid) return joiningDate ?? null;
  const next = new Date(`${lastPaid.periodEnd}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

export interface FnfLine {
  source: (typeof fnfItems.$inferInsert)['source'];
  isEarning: boolean;
  label: string;
  amount: number;
  calculationNote: string | null;
  referenceId?: string | null;
  referenceNumber?: string | null;
  displayOrder: number;
}

/**
 * Computes the settlement, replacing any earlier draft.
 *
 * Rebuilt rather than patched, for the same reason a payroll run is: a
 * recomputation after a clearance decision has to be able to *remove* a line,
 * and a patch cannot. Only a draft can be recomputed.
 */
export async function computeSettlement(
  tenantId: string,
  exitId: string,
  input: ComputeFnfInput,
  userId: string | null,
) {
  return db.transaction(async (tx) => {
    const exit = await getExit(tenantId, exitId, tx);
    if (exit.status === 'SETTLED') throw new ConflictError('This exit has already been settled.');
    if (exit.settlement && exit.settlement.status !== 'DRAFT') {
      throw new ConflictError(
        `The settlement is ${exit.settlement.status.toLowerCase()} and can no longer be recomputed. Reopen it first.`,
      );
    }

    const [person] = await tx
      .select({
        id: employees.id,
        employeeCode: employees.employeeCode,
        firstName: employees.firstName,
        lastName: employees.lastName,
        joiningDate: employees.joiningDate,
        designation: designations.name,
      })
      .from(employees)
      .leftJoin(designations, eq(designations.id, employees.designationId))
      .where(and(eq(employees.tenantId, tenantId), eq(employees.id, exit.employeeId)))
      .limit(1);
    if (!person) throw new NotFoundError('Employee');

    const structure = await getStructureOnDate(tenantId, exit.employeeId, exit.lastWorkingDate, tx);
    if (!structure) {
      throw new ConflictError('No salary structure is in force on the last working day, so nothing can be settled.');
    }

    const items = await tx
      .select()
      .from(salaryStructureItems)
      .where(eq(salaryStructureItems.structureId, structure.id))
      .orderBy(asc(salaryStructureItems.displayOrder));

    const monthlyGross = round2(
      items.filter((i) => i.componentType === 'EARNING' && !i.isEmployerContribution).reduce((s, i) => s + num(i.amount), 0),
    );

    const lines: FnfLine[] = [];

    /* ---- salary for days not yet paid ---- */
    const periodStart = (await firstUnpaidDate(tenantId, exit.employeeId, person.joiningDate, tx)) ?? exit.lastWorkingDate;
    const periodEnd = exit.lastWorkingDate;

    // A fixed 30-day divisor is used here deliberately: the settlement covers a
    // part month, and dividing by that part month's own length would make the
    // day rate depend on which month somebody happened to leave in.
    const payrollDays = 30;
    const payableDays = periodStart <= periodEnd ? datesBetween(periodStart, periodEnd).length : 0;
    const dayRate = round2(monthlyGross / payrollDays);
    const salaryAmount = round2(Math.min(payableDays, payrollDays) * dayRate);

    if (salaryAmount > 0) {
      lines.push({
        source: 'SALARY',
        isEarning: true,
        label: 'Salary for the final period',
        amount: salaryAmount,
        calculationNote: `${payableDays} day(s) from ${periodStart} at ${dayRate.toFixed(2)} a day`,
        displayOrder: 10,
      });
    }

    /* ---- leave encashment, at whatever the ledger says is available ---- */
    const balances = await tx
      .select({
        leaveTypeName: leaveTypes.name,
        encashmentAllowed: leaveTypes.encashmentAllowed,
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
        and(
          eq(leaveBalances.tenantId, tenantId),
          eq(leaveBalances.employeeId, exit.employeeId),
          eq(leaveBalances.year, Number(exit.lastWorkingDate.slice(0, 4))),
        ),
      );

    const encashable = round2(
      balances.filter((b) => b.encashmentAllowed).reduce((sum, b) => sum + Math.max(0, availableOf(b)), 0),
    );
    const encashDays = input.leaveEncashmentDays ?? encashable;
    if (encashDays > encashable) {
      throw new ConflictError(`Only ${encashable} day(s) of encashable leave are available; ${encashDays} were asked for.`);
    }

    const encashAmount = round2(encashDays * dayRate);
    if (encashAmount > 0) {
      lines.push({
        source: 'LEAVE_ENCASHMENT',
        isEarning: true,
        label: 'Leave encashment',
        amount: encashAmount,
        calculationNote: `${encashDays} day(s) at ${dayRate.toFixed(2)} a day`,
        displayOrder: 20,
      });
    }

    /* ---- claims approved but never paid ---- */
    const claims = await tx
      .select()
      .from(reimbursementClaims)
      .where(
        and(
          eq(reimbursementClaims.tenantId, tenantId),
          eq(reimbursementClaims.employeeId, exit.employeeId),
          eq(reimbursementClaims.status, 'APPROVED'),
          isNull(reimbursementClaims.paidInRunId),
          isNull(reimbursementClaims.deletedAt),
        ),
      );
    for (const claim of claims) {
      const amount = round2(num(claim.approvedAmount));
      if (amount <= 0) continue;
      lines.push({
        source: 'REIMBURSEMENT',
        isEarning: true,
        label: `Reimbursement — ${claim.category}`,
        amount,
        calculationNote: `${claim.documentNumber}, approved but not yet paid`,
        referenceId: claim.id,
        referenceNumber: claim.documentNumber,
        displayOrder: 30,
      });
    }

    /* ---- figures somebody has to state ---- */
    if (input.gratuityAmount > 0) {
      lines.push({
        source: 'GRATUITY',
        isEarning: true,
        label: 'Gratuity',
        amount: round2(input.gratuityAmount),
        // Deliberately not computed: eligibility and the formula differ by
        // jurisdiction and by how a company counts service.
        calculationNote: 'Entered manually',
        displayOrder: 40,
      });
    }
    if (input.bonusAmount > 0) {
      lines.push({ source: 'BONUS', isEarning: true, label: 'Bonus', amount: round2(input.bonusAmount), calculationNote: 'Entered manually', displayOrder: 50 });
    }
    if (input.otherEarnings > 0) {
      lines.push({
        source: 'OTHER',
        isEarning: true,
        label: input.otherEarningsLabel?.trim() || 'Other earnings',
        amount: round2(input.otherEarnings),
        calculationNote: 'Entered manually',
        displayOrder: 60,
      });
    }

    /* ---- notice pay recovered, when notice was short ---- */
    const shortfall = Math.max(0, exit.noticeDaysRequired - exit.noticeDaysServed);
    if (shortfall > 0 && !exit.noticeShortfallWaived) {
      const noticeAmount = round2(shortfall * dayRate);
      lines.push({
        source: 'NOTICE_RECOVERY',
        isEarning: false,
        label: 'Notice pay recovery',
        amount: noticeAmount,
        calculationNote: `${shortfall} day(s) short of ${exit.noticeDaysRequired} at ${dayRate.toFixed(2)} a day`,
        displayOrder: 70,
      });
    }

    /* ---- loans still outstanding ---- */
    const loans = await tx
      .select()
      .from(employeeLoans)
      .where(
        and(
          eq(employeeLoans.tenantId, tenantId),
          eq(employeeLoans.employeeId, exit.employeeId),
          eq(employeeLoans.status, 'DISBURSED'),
          isNull(employeeLoans.deletedAt),
          sql`${employeeLoans.outstandingPrincipal} > 0`,
        ),
      );
    for (const loan of loans) {
      const outstanding = round2(num(loan.outstandingPrincipal));
      lines.push({
        source: 'LOAN_RECOVERY',
        isEarning: false,
        label: loan.kind === 'SALARY_ADVANCE' ? 'Salary advance recovery' : 'Loan recovery',
        amount: outstanding,
        calculationNote: `${loan.documentNumber}, full outstanding balance`,
        referenceId: loan.id,
        referenceNumber: loan.documentNumber,
        displayOrder: 80,
      });
    }

    /* ---- what the departments say is owed ---- */
    for (const item of exit.clearance) {
      const amount = round2(num(item.recoveryAmount));
      if (amount <= 0) continue;
      lines.push({
        source: 'CLEARANCE_RECOVERY',
        isEarning: false,
        label: `${item.department} recovery`,
        amount,
        calculationNote: item.remarks?.slice(0, 300) ?? null,
        referenceId: item.id,
        displayOrder: 90,
      });
    }

    if (input.otherDeductions > 0) {
      lines.push({
        source: 'OTHER',
        isEarning: false,
        label: input.otherDeductionsLabel?.trim() || 'Other deductions',
        amount: round2(input.otherDeductions),
        calculationNote: 'Entered manually',
        displayOrder: 100,
      });
    }

    const totalEarnings = round2(lines.filter((l) => l.isEarning).reduce((s, l) => s + l.amount, 0));
    const totalDeductions = round2(lines.filter((l) => !l.isEarning).reduce((s, l) => s + l.amount, 0));
    const netPayable = round2(totalEarnings - totalDeductions);

    /* ---- write it ---- */
    const existing = exit.settlement;
    if (existing) {
      await tx.delete(fnfItems).where(eq(fnfItems.fnfId, existing.id));
    }

    const documentNumber = existing?.documentNumber ?? (await nextDocumentNumber(tx, tenantId, 'FULL_AND_FINAL'));

    const values = {
      tenantId,
      exitId,
      employeeId: exit.employeeId,
      documentNumber,
      employeeCode: person.employeeCode,
      employeeName: [person.firstName, person.lastName].filter(Boolean).join(' '),
      designation: person.designation ?? null,
      joiningDate: person.joiningDate ?? null,
      lastWorkingDate: exit.lastWorkingDate,
      periodStart,
      periodEnd,
      payableDays: String(payableDays),
      payrollDays: String(payrollDays),
      leaveEncashmentDays: String(encashDays),
      noticeShortfallDays: shortfall,
      totalEarnings: String(totalEarnings),
      totalDeductions: String(totalDeductions),
      netPayable: String(netPayable),
      remarks: input.remarks ?? null,
      computedBy: userId,
      computedAt: new Date(),
      updatedBy: userId,
      updatedAt: new Date(),
    };

    const settlement = existing
      ? (await tx.update(fullAndFinalSettlements).set(values).where(eq(fullAndFinalSettlements.id, existing.id)).returning())[0]!
      : (await tx.insert(fullAndFinalSettlements).values({ ...values, createdBy: userId }).returning())[0]!;

    await tx.insert(fnfItems).values(
      lines.map((line) => ({
        tenantId,
        fnfId: settlement.id,
        source: line.source,
        isEarning: line.isEarning,
        label: line.label,
        amount: String(line.amount),
        calculationNote: line.calculationNote,
        referenceId: line.referenceId ?? null,
        referenceNumber: line.referenceNumber ?? null,
        displayOrder: line.displayOrder,
      })),
    );

    return { ...settlement, items: lines, encashableDays: encashable };
  });
}

export async function getSettlement(tenantId: string, id: string, conn: DbLike = db) {
  const [settlement] = await conn
    .select()
    .from(fullAndFinalSettlements)
    .where(and(eq(fullAndFinalSettlements.tenantId, tenantId), eq(fullAndFinalSettlements.id, id), isNull(fullAndFinalSettlements.deletedAt)))
    .limit(1);
  if (!settlement) throw new NotFoundError('Settlement');

  const items = await conn.select().from(fnfItems).where(eq(fnfItems.fnfId, id)).orderBy(asc(fnfItems.displayOrder));
  return { ...settlement, items };
}

/**
 * Approves a settlement.
 *
 * Refused while any clearance item is blocked. Clearance that cannot stop a
 * payment is decoration, and the whole point of it is that somebody still has
 * the laptop.
 */
export async function approveSettlement(tenantId: string, id: string, input: ApproveFnfInput, userId: string | null) {
  return db.transaction(async (tx) => {
    const settlement = await getSettlement(tenantId, id, tx);
    if (settlement.status !== 'DRAFT') {
      throw new ConflictError(`${settlement.documentNumber} is ${settlement.status.toLowerCase()} and cannot be approved.`);
    }

    const blocked = await tx
      .select({ department: exitClearanceItems.department, remarks: exitClearanceItems.remarks })
      .from(exitClearanceItems)
      .where(and(eq(exitClearanceItems.exitId, settlement.exitId), eq(exitClearanceItems.status, 'BLOCKED')));
    if (blocked.length > 0) {
      throw new ConflictError(
        `${blocked.length} clearance item(s) are blocked. First: ${blocked[0]!.department} — ${blocked[0]!.remarks ?? 'no reason given'}`,
      );
    }

    const pending = await tx
      .select({ department: exitClearanceItems.department })
      .from(exitClearanceItems)
      .where(and(eq(exitClearanceItems.exitId, settlement.exitId), eq(exitClearanceItems.status, 'PENDING')));
    if (pending.length > 0) {
      throw new ConflictError(
        `${pending.length} clearance item(s) are still pending: ${pending.map((p) => p.department).join(', ')}.`,
      );
    }

    const [row] = await tx
      .update(fullAndFinalSettlements)
      .set({
        status: 'APPROVED',
        approvedBy: userId,
        approvedAt: new Date(),
        remarks: input.remarks ?? settlement.remarks,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(fullAndFinalSettlements.id, id))
      .returning();
    return row!;
  });
}

/** Reopens an approved settlement so it can be recomputed. Impossible once paid. */
export async function reopenSettlement(tenantId: string, id: string, userId: string | null) {
  const settlement = await getSettlement(tenantId, id);
  if (settlement.status !== 'APPROVED') {
    throw new ConflictError(
      settlement.status === 'PAID'
        ? `${settlement.documentNumber} has been paid and cannot be reopened.`
        : `${settlement.documentNumber} is ${settlement.status.toLowerCase()} and is not open to reopening.`,
    );
  }

  const [row] = await db
    .update(fullAndFinalSettlements)
    .set({ status: 'DRAFT', approvedBy: null, approvedAt: null, updatedBy: userId, updatedAt: new Date() })
    .where(eq(fullAndFinalSettlements.id, id))
    .returning();
  return row!;
}

/**
 * Records that the settlement has been paid.
 *
 * This is where everything it touched is actually closed out: the loans it
 * recovered are settled, the claims it paid are marked paid, the exit is marked
 * settled, and the employee moves to an exited employment status so payroll
 * stops picking them up.
 */
export async function paySettlement(tenantId: string, id: string, userId: string | null) {
  return db.transaction(async (tx) => {
    const settlement = await getSettlement(tenantId, id, tx);
    if (settlement.status !== 'APPROVED') {
      throw new ConflictError(`${settlement.documentNumber} must be approved before it can be marked paid.`);
    }

    /* Loans the settlement recovered are repaid in full and close themselves. */
    for (const item of settlement.items) {
      if (item.source === 'LOAN_RECOVERY' && item.referenceId) {
        await tx.insert(loanRepayments).values({
          tenantId,
          loanId: item.referenceId,
          source: 'SETTLEMENT',
          repaymentDate: settlement.lastWorkingDate,
          amount: item.amount,
          principalComponent: item.amount,
          interestComponent: '0',
          outstandingAfter: '0',
          notes: `Recovered by ${settlement.documentNumber}`,
          createdBy: userId,
        });
        await recomputeLoanBalance(tx, tenantId, item.referenceId);
      }

      if (item.source === 'REIMBURSEMENT' && item.referenceId) {
        await tx
          .update(reimbursementClaims)
          .set({ status: 'PAID', updatedBy: userId, updatedAt: new Date() })
          .where(eq(reimbursementClaims.id, item.referenceId));
      }
    }

    /*
     * The employee moves to an exited status, which is what stops the next
     * payroll run and the next roster generation from picking them up.
     */
    const [exitedStatus] = await tx
      .select({ id: employmentStatuses.id })
      .from(employmentStatuses)
      .where(
        and(
          eq(employmentStatuses.tenantId, tenantId),
          eq(employmentStatuses.behaviour, 'EXITED'),
          isNull(employmentStatuses.deletedAt),
        ),
      )
      .limit(1);

    if (exitedStatus) {
      await tx
        .update(employees)
        .set({ employmentStatusId: exitedStatus.id, updatedBy: userId, updatedAt: new Date() })
        .where(eq(employees.id, settlement.employeeId));
    }

    await tx
      .update(employeeExits)
      .set({
        status: 'SETTLED',
        deactivatedAt: new Date(),
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(employeeExits.id, settlement.exitId));

    const [row] = await tx
      .update(fullAndFinalSettlements)
      .set({ status: 'PAID', paidBy: userId, paidAt: new Date(), updatedBy: userId, updatedAt: new Date() })
      .where(eq(fullAndFinalSettlements.id, id))
      .returning();

    return { ...row!, exitedStatusApplied: !!exitedStatus };
  });
}
