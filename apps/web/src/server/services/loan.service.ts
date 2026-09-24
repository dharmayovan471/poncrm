import { and, asc, count, desc, eq, gte, isNull, lte, or, sql } from 'drizzle-orm';
import type {
  CreateLoanInput,
  CreateReimbursementInput,
  DecideLoanInput,
  DecideReimbursementInput,
  DisburseLoanInput,
  LoanListQuery,
  PreviewLoanInput,
  RecordRepaymentInput,
  ReimbursementListQuery,
} from '@pon/shared';

import { db, employeeLoans, employees, loanRepayments, reimbursementClaims } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { nextDocumentNumber, type DbLike } from './number-series.service';

/**
 * Loans, advances and reimbursements (spec §40–41).
 *
 * The outstanding balance on a loan is never set directly. It is recomputed
 * from the repayment rows every time one is added or removed, which is what
 * makes a recalculated payroll run safe: the run deletes its own repayment rows
 * and writes new ones, and the balance follows without anybody having to
 * remember to undo an increment.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/* ------------------------------------------------------------------ */
/* The schedule                                                        */
/* ------------------------------------------------------------------ */

export interface LoanSchedule {
  emiAmount: number;
  totalInterest: number;
  totalPayable: number;
  /** One row per instalment, so the employee sees the whole commitment. */
  instalments: { number: number; principal: number; interest: number; amount: number; balance: number }[];
}

/**
 * Works out the instalment and the schedule behind it.
 *
 * The two interest methods give materially different totals for the same
 * headline rate, which is exactly why the method is recorded rather than
 * assumed:
 *
 *   FLAT      interest on the original principal for the whole term, spread
 *             evenly — simple to explain, and dearer than it looks
 *   REDUCING  interest each month on what is still owed, which is the standard
 *             amortising loan
 */
export function buildSchedule(input: PreviewLoanInput): LoanSchedule {
  const principal = num(input.principalAmount);
  const months = Math.max(1, Math.trunc(input.tenureMonths));
  const annualRate = num(input.interestRate);

  if (input.interestMethod === 'NONE' || annualRate <= 0) {
    const emi = round2(principal / months);
    return {
      emiAmount: emi,
      totalInterest: 0,
      totalPayable: principal,
      instalments: evenInstalments(principal, months, emi, 0),
    };
  }

  if (input.interestMethod === 'FLAT') {
    const totalInterest = round2((principal * annualRate * (months / 12)) / 100);
    const emi = round2((principal + totalInterest) / months);
    return {
      emiAmount: emi,
      totalInterest,
      totalPayable: round2(principal + totalInterest),
      instalments: evenInstalments(principal, months, emi, round2(totalInterest / months)),
    };
  }

  // REDUCING — the standard amortisation formula, with the zero-rate case
  // already handled above so the division below is safe.
  const monthlyRate = annualRate / 12 / 100;
  const factor = Math.pow(1 + monthlyRate, months);
  const emi = round2((principal * monthlyRate * factor) / (factor - 1));

  const instalments: LoanSchedule['instalments'] = [];
  let balance = principal;
  let totalInterest = 0;

  for (let n = 1; n <= months; n += 1) {
    const interest = round2(balance * monthlyRate);
    // The last instalment clears whatever is left, so rounding across the term
    // cannot leave a few paise owing for ever.
    const isLast = n === months;
    const principalPart = isLast ? round2(balance) : round2(emi - interest);
    const amount = isLast ? round2(principalPart + interest) : emi;
    balance = round2(balance - principalPart);
    totalInterest = round2(totalInterest + interest);
    instalments.push({ number: n, principal: principalPart, interest, amount, balance: Math.max(0, balance) });
  }

  return {
    emiAmount: emi,
    totalInterest,
    totalPayable: round2(principal + totalInterest),
    instalments,
  };
}

function evenInstalments(principal: number, months: number, emi: number, interestPerMonth: number) {
  const out: LoanSchedule['instalments'] = [];
  let balance = principal;
  const principalPerMonth = round2(emi - interestPerMonth);

  for (let n = 1; n <= months; n += 1) {
    const isLast = n === months;
    const principalPart = isLast ? round2(balance) : principalPerMonth;
    balance = round2(balance - principalPart);
    out.push({
      number: n,
      principal: principalPart,
      interest: interestPerMonth,
      amount: round2(principalPart + interestPerMonth),
      balance: Math.max(0, balance),
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Balance                                                             */
/* ------------------------------------------------------------------ */

/**
 * Rebuilds a loan's balance from its repayment rows.
 *
 * Called after every change to those rows rather than adjusting a running
 * total, so a payroll run that is recalculated — deleting and rewriting its
 * repayments — leaves the loan correct without a compensating step anybody
 * could forget.
 */
export async function recomputeLoanBalance(conn: DbLike, tenantId: string, loanId: string) {
  const [loan] = await conn
    .select()
    .from(employeeLoans)
    .where(and(eq(employeeLoans.tenantId, tenantId), eq(employeeLoans.id, loanId)))
    .limit(1);
  if (!loan) throw new NotFoundError('Loan');

  const rows = await conn
    .select({
      amount: loanRepayments.amount,
      principalComponent: loanRepayments.principalComponent,
      interestComponent: loanRepayments.interestComponent,
    })
    .from(loanRepayments)
    .where(eq(loanRepayments.loanId, loanId));

  const repaidPrincipal = round2(rows.reduce((sum, r) => sum + num(r.principalComponent), 0));
  const repaidTotal = round2(rows.reduce((sum, r) => sum + num(r.amount), 0));
  const outstandingPrincipal = Math.max(0, round2(num(loan.principalAmount) - repaidPrincipal));

  const repaidInterest = round2(rows.reduce((sum, r) => sum + num(r.interestComponent), 0));
  const outstandingInterest = Math.max(0, round2(num(loan.totalInterest) - repaidInterest));

  // A loan closes itself when nothing is left. Doing it here rather than in the
  // payroll run means a manual settlement closes it too.
  const shouldClose = loan.status === 'DISBURSED' && outstandingPrincipal <= 0;

  await conn
    .update(employeeLoans)
    .set({
      outstandingPrincipal: String(outstandingPrincipal),
      outstandingInterest: String(outstandingInterest),
      totalRepaid: String(repaidTotal),
      ...(shouldClose ? { status: 'CLOSED' as const, closedAt: new Date() } : {}),
      updatedAt: new Date(),
    })
    .where(eq(employeeLoans.id, loanId));

  return { outstandingPrincipal, outstandingInterest, totalRepaid: repaidTotal, closed: shouldClose };
}

/* ------------------------------------------------------------------ */
/* Loans                                                               */
/* ------------------------------------------------------------------ */

export async function listLoans(tenantId: string, query: LoanListQuery) {
  const conditions = [eq(employeeLoans.tenantId, tenantId), isNull(employeeLoans.deletedAt)];
  if (query.employeeId) conditions.push(eq(employeeLoans.employeeId, query.employeeId));
  if (query.status) conditions.push(eq(employeeLoans.status, query.status));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: employeeLoans.id,
        documentNumber: employeeLoans.documentNumber,
        employeeId: employeeLoans.employeeId,
        employeeCode: employees.employeeCode,
        firstName: employees.firstName,
        lastName: employees.lastName,
        kind: employeeLoans.kind,
        principalAmount: employeeLoans.principalAmount,
        interestMethod: employeeLoans.interestMethod,
        interestRate: employeeLoans.interestRate,
        tenureMonths: employeeLoans.tenureMonths,
        emiAmount: employeeLoans.emiAmount,
        totalInterest: employeeLoans.totalInterest,
        outstandingPrincipal: employeeLoans.outstandingPrincipal,
        totalRepaid: employeeLoans.totalRepaid,
        requestDate: employeeLoans.requestDate,
        disbursedDate: employeeLoans.disbursedDate,
        firstDeductionYear: employeeLoans.firstDeductionYear,
        firstDeductionMonth: employeeLoans.firstDeductionMonth,
        purpose: employeeLoans.purpose,
        status: employeeLoans.status,
        decidedAt: employeeLoans.decidedAt,
        decisionRemarks: employeeLoans.decisionRemarks,
        createdAt: employeeLoans.createdAt,
      })
      .from(employeeLoans)
      .innerJoin(employees, eq(employees.id, employeeLoans.employeeId))
      .where(where)
      .orderBy(desc(employeeLoans.requestDate), desc(employeeLoans.createdAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(employeeLoans).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getLoan(tenantId: string, id: string) {
  const [loan] = await db
    .select()
    .from(employeeLoans)
    .where(and(eq(employeeLoans.tenantId, tenantId), eq(employeeLoans.id, id), isNull(employeeLoans.deletedAt)))
    .limit(1);
  if (!loan) throw new NotFoundError('Loan');

  const repayments = await db
    .select()
    .from(loanRepayments)
    .where(eq(loanRepayments.loanId, id))
    .orderBy(asc(loanRepayments.repaymentDate), asc(loanRepayments.createdAt));

  return { ...loan, repayments };
}

export async function createLoan(tenantId: string, input: CreateLoanInput, userId: string | null) {
  return db.transaction(async (tx) => {
    const [employee] = await tx
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.tenantId, tenantId), eq(employees.id, input.employeeId), isNull(employees.deletedAt)))
      .limit(1);
    if (!employee) throw new NotFoundError('Employee');

    const documentNumber = await nextDocumentNumber(tx, tenantId, 'EMPLOYEE_LOAN');

    /*
     * The schedule is computed now and stored, so the employee sees the
     * instalment and the total cost before anyone approves anything. It is
     * recomputed on approval only if the terms changed, and never after that.
     */
    const schedule = buildSchedule(input);

    const [row] = await tx
      .insert(employeeLoans)
      .values({
        tenantId,
        employeeId: input.employeeId,
        documentNumber,
        kind: input.kind,
        principalAmount: String(input.principalAmount),
        interestMethod: input.interestMethod,
        interestRate: String(input.interestRate),
        tenureMonths: input.tenureMonths,
        emiAmount: String(schedule.emiAmount),
        totalInterest: String(schedule.totalInterest),
        requestDate: input.requestDate,
        firstDeductionYear: input.firstDeductionYear,
        firstDeductionMonth: input.firstDeductionMonth,
        outstandingPrincipal: String(input.principalAmount),
        outstandingInterest: String(schedule.totalInterest),
        purpose: input.purpose ?? null,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();
    return { ...row!, schedule };
  });
}

export async function decideLoan(tenantId: string, id: string, input: DecideLoanInput, userId: string | null) {
  return db.transaction(async (tx) => {
    const [loan] = await tx
      .select()
      .from(employeeLoans)
      .where(and(eq(employeeLoans.tenantId, tenantId), eq(employeeLoans.id, id), isNull(employeeLoans.deletedAt)))
      .limit(1)
      .for('update');
    if (!loan) throw new NotFoundError('Loan');
    if (loan.status !== 'PENDING') throw new ConflictError(`${loan.documentNumber} has already been ${loan.status.toLowerCase()}.`);

    const [row] = await tx
      .update(employeeLoans)
      .set({
        status: input.decision,
        decidedBy: userId,
        decidedAt: new Date(),
        decisionRemarks: input.decisionRemarks ?? null,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(employeeLoans.id, id))
      .returning();
    return row!;
  });
}

/**
 * Marks an approved loan as paid out.
 *
 * Only a disbursed loan is deducted from — approving a loan commits to it, but
 * recovering money nobody has handed over yet would be its own kind of wrong.
 */
export async function disburseLoan(tenantId: string, id: string, input: DisburseLoanInput, userId: string | null) {
  return db.transaction(async (tx) => {
    const [loan] = await tx
      .select()
      .from(employeeLoans)
      .where(and(eq(employeeLoans.tenantId, tenantId), eq(employeeLoans.id, id), isNull(employeeLoans.deletedAt)))
      .limit(1)
      .for('update');
    if (!loan) throw new NotFoundError('Loan');
    if (loan.status !== 'APPROVED') {
      throw new ConflictError(`${loan.documentNumber} is ${loan.status.toLowerCase()} and cannot be disbursed.`);
    }

    const [row] = await tx
      .update(employeeLoans)
      .set({ status: 'DISBURSED', disbursedDate: input.disbursedDate, updatedBy: userId, updatedAt: new Date() })
      .where(eq(employeeLoans.id, id))
      .returning();
    return row!;
  });
}

/** A repayment outside payroll — a lump sum, a settlement, or a write-off. */
export async function recordRepayment(tenantId: string, id: string, input: RecordRepaymentInput, userId: string | null) {
  return db.transaction(async (tx) => {
    const [loan] = await tx
      .select()
      .from(employeeLoans)
      .where(and(eq(employeeLoans.tenantId, tenantId), eq(employeeLoans.id, id), isNull(employeeLoans.deletedAt)))
      .limit(1)
      .for('update');
    if (!loan) throw new NotFoundError('Loan');
    if (loan.status !== 'DISBURSED') {
      throw new ConflictError(`${loan.documentNumber} is ${loan.status.toLowerCase()}; only a disbursed loan can be repaid.`);
    }

    const outstanding = num(loan.outstandingPrincipal);
    if (input.amount > outstanding) {
      throw new ConflictError(`Only ${outstanding.toFixed(2)} is outstanding; ${input.amount.toFixed(2)} cannot be repaid.`);
    }

    await tx.insert(loanRepayments).values({
      tenantId,
      loanId: id,
      source: input.source,
      repaymentDate: input.repaymentDate,
      amount: String(input.amount),
      principalComponent: String(input.amount),
      interestComponent: '0',
      outstandingAfter: String(round2(outstanding - input.amount)),
      notes: input.notes ?? null,
      createdBy: userId,
    });

    return recomputeLoanBalance(tx, tenantId, id);
  });
}

/**
 * The loans a payroll run should deduct from, for one employee.
 *
 * Only disbursed loans with something still owing, and only once the first
 * deduction period has arrived — a loan disbursed in March with recovery
 * starting in June is not touched by the April run.
 */
export async function loansDueForPeriod(
  tenantId: string,
  employeeId: string,
  year: number,
  month: number,
  conn: DbLike = db,
) {
  const rows = await conn
    .select()
    .from(employeeLoans)
    .where(
      and(
        eq(employeeLoans.tenantId, tenantId),
        eq(employeeLoans.employeeId, employeeId),
        eq(employeeLoans.status, 'DISBURSED'),
        isNull(employeeLoans.deletedAt),
        sql`${employeeLoans.outstandingPrincipal} > 0`,
      ),
    )
    .orderBy(asc(employeeLoans.createdAt));

  const periodKey = year * 12 + month;
  return rows.filter((loan) => {
    if (loan.firstDeductionYear === null || loan.firstDeductionMonth === null) return true;
    return loan.firstDeductionYear * 12 + loan.firstDeductionMonth <= periodKey;
  });
}

/* ------------------------------------------------------------------ */
/* Reimbursements                                                      */
/* ------------------------------------------------------------------ */

export async function listReimbursements(tenantId: string, query: ReimbursementListQuery) {
  const conditions = [eq(reimbursementClaims.tenantId, tenantId), isNull(reimbursementClaims.deletedAt)];
  if (query.employeeId) conditions.push(eq(reimbursementClaims.employeeId, query.employeeId));
  if (query.status) conditions.push(eq(reimbursementClaims.status, query.status));
  if (query.fromDate) conditions.push(gte(reimbursementClaims.expenseDate, query.fromDate));
  if (query.toDate) conditions.push(lte(reimbursementClaims.expenseDate, query.toDate));
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        id: reimbursementClaims.id,
        documentNumber: reimbursementClaims.documentNumber,
        employeeId: reimbursementClaims.employeeId,
        employeeCode: employees.employeeCode,
        firstName: employees.firstName,
        lastName: employees.lastName,
        category: reimbursementClaims.category,
        expenseDate: reimbursementClaims.expenseDate,
        claimedAmount: reimbursementClaims.claimedAmount,
        approvedAmount: reimbursementClaims.approvedAmount,
        description: reimbursementClaims.description,
        isTaxable: reimbursementClaims.isTaxable,
        status: reimbursementClaims.status,
        decidedAt: reimbursementClaims.decidedAt,
        decisionRemarks: reimbursementClaims.decisionRemarks,
        paidInRunId: reimbursementClaims.paidInRunId,
        createdAt: reimbursementClaims.createdAt,
      })
      .from(reimbursementClaims)
      .innerJoin(employees, eq(employees.id, reimbursementClaims.employeeId))
      .where(where)
      .orderBy(desc(reimbursementClaims.expenseDate), desc(reimbursementClaims.createdAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(reimbursementClaims).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function createReimbursement(tenantId: string, input: CreateReimbursementInput, userId: string | null) {
  return db.transaction(async (tx) => {
    const [employee] = await tx
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.tenantId, tenantId), eq(employees.id, input.employeeId), isNull(employees.deletedAt)))
      .limit(1);
    if (!employee) throw new NotFoundError('Employee');

    const documentNumber = await nextDocumentNumber(tx, tenantId, 'REIMBURSEMENT');

    const [row] = await tx
      .insert(reimbursementClaims)
      .values({
        tenantId,
        employeeId: input.employeeId,
        documentNumber,
        category: input.category,
        expenseDate: input.expenseDate,
        claimedAmount: String(input.claimedAmount),
        description: input.description,
        documentId: input.documentId ?? null,
        isTaxable: input.isTaxable,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();
    return row!;
  });
}

export async function decideReimbursement(
  tenantId: string,
  id: string,
  input: DecideReimbursementInput,
  userId: string | null,
) {
  return db.transaction(async (tx) => {
    const [claim] = await tx
      .select()
      .from(reimbursementClaims)
      .where(and(eq(reimbursementClaims.tenantId, tenantId), eq(reimbursementClaims.id, id), isNull(reimbursementClaims.deletedAt)))
      .limit(1)
      .for('update');
    if (!claim) throw new NotFoundError('Reimbursement claim');
    if (claim.status !== 'PENDING') {
      throw new ConflictError(`${claim.documentNumber} has already been ${claim.status.toLowerCase()}.`);
    }

    if (input.decision === 'REJECTED') {
      const [rejected] = await tx
        .update(reimbursementClaims)
        .set({
          status: 'REJECTED',
          approvedAmount: '0',
          decidedBy: userId,
          decidedAt: new Date(),
          decisionRemarks: input.decisionRemarks ?? null,
          updatedBy: userId,
          updatedAt: new Date(),
        })
        .where(eq(reimbursementClaims.id, id))
        .returning();
      return rejected!;
    }

    const claimed = num(claim.claimedAmount);
    const approved = input.approvedAmount ?? claimed;
    if (approved > claimed) {
      throw new ConflictError(`Only ${claimed.toFixed(2)} was claimed; ${approved.toFixed(2)} cannot be approved.`);
    }

    const [row] = await tx
      .update(reimbursementClaims)
      .set({
        status: 'APPROVED',
        approvedAmount: String(approved),
        isTaxable: input.isTaxable ?? claim.isTaxable,
        decidedBy: userId,
        decidedAt: new Date(),
        decisionRemarks: input.decisionRemarks ?? null,
        updatedBy: userId,
        updatedAt: new Date(),
      })
      .where(eq(reimbursementClaims.id, id))
      .returning();
    return row!;
  });
}

/**
 * Approved claims a payroll run should pay.
 *
 * Only claims not already attached to a run, so a recalculation cannot pay one
 * twice — the run releases its own claims first, then takes what is free.
 */
export async function reimbursementsDueForPeriod(
  tenantId: string,
  employeeId: string,
  periodEnd: string,
  conn: DbLike = db,
) {
  return conn
    .select()
    .from(reimbursementClaims)
    .where(
      and(
        eq(reimbursementClaims.tenantId, tenantId),
        eq(reimbursementClaims.employeeId, employeeId),
        eq(reimbursementClaims.status, 'APPROVED'),
        isNull(reimbursementClaims.deletedAt),
        isNull(reimbursementClaims.paidInRunId),
        lte(reimbursementClaims.expenseDate, periodEnd),
      ),
    )
    .orderBy(asc(reimbursementClaims.expenseDate));
}

export async function cancelReimbursement(tenantId: string, id: string, userId: string | null) {
  const [claim] = await db
    .select({ id: reimbursementClaims.id, status: reimbursementClaims.status, documentNumber: reimbursementClaims.documentNumber })
    .from(reimbursementClaims)
    .where(and(eq(reimbursementClaims.tenantId, tenantId), eq(reimbursementClaims.id, id), isNull(reimbursementClaims.deletedAt)))
    .limit(1);
  if (!claim) throw new NotFoundError('Reimbursement claim');
  if (claim.status !== 'PENDING') {
    throw new ConflictError(`${claim.documentNumber} has already been ${claim.status.toLowerCase()} and cannot be withdrawn.`);
  }

  const [row] = await db
    .update(reimbursementClaims)
    .set({ status: 'CANCELLED', updatedBy: userId, updatedAt: new Date() })
    .where(eq(reimbursementClaims.id, id))
    .returning();
  return row!;
}
