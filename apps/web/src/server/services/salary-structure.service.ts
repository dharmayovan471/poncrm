import { and, asc, desc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import {
  db,
  employees,
  salaryComponents,
  salaryRevisions,
  salaryStructureItems,
  salaryStructures,
} from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import { nextDocumentNumber, type DbLike } from './number-series.service';

/**
 * Salary structures (spec §21–22).
 *
 * The governing rule is that a structure is never edited once it is ACTIVE.
 * Changing someone's pay writes a new structure, closes the previous one, and
 * records a revision linking the two — so a payslip issued last April keeps
 * reporting last April's figures no matter how many times pay has moved since
 * (§74).
 */

const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** The component every percentage rule is measured against, by convention. */
const BASIC_CODE = 'BASIC';

export interface StructureItemInput {
  componentId: string;
  calculationType: 'FIXED' | 'PERCENT_OF_BASIC' | 'PERCENT_OF_GROSS' | 'PERCENT_OF_CTC' | 'STATUTORY' | 'VARIABLE';
  /** Required for PERCENT_OF_*; ignored otherwise. */
  percentage?: number | null;
  /** Required for FIXED; ignored otherwise. */
  amount?: number | null;
  displayOrder?: number;
}

export interface ResolvedItem {
  componentId: string;
  componentCode: string;
  componentName: string;
  componentType: 'EARNING' | 'DEDUCTION';
  calculationType: StructureItemInput['calculationType'];
  percentage: number | null;
  amount: number;
  isEmployerContribution: boolean;
  partOfPfWages: boolean;
  partOfEsiWages: boolean;
  proRataOnLop: boolean;
  displayOrder: number;
}

export interface StructureTotals {
  grossEarnings: number;
  totalDeductions: number;
  employerContributions: number;
  netSalary: number;
  ctc: number;
}

/**
 * Turns the entered lines into concrete monthly amounts.
 *
 * Resolved in passes rather than in one sweep, because the rules reference one
 * another: HRA is a percentage of basic, and a percentage of *gross* cannot
 * include itself without being circular. The passes fix an order that
 * terminates:
 *
 *   1. FIXED                — amounts as entered
 *   2. PERCENT_OF_BASIC     — measured against the basic line from pass 1
 *   3. PERCENT_OF_CTC       — against a CTC that is not yet final, so it is
 *                             measured on passes 1-2, and the UI says so
 *   4. PERCENT_OF_GROSS     — against gross from passes 1-3 only
 *   5. STATUTORY / VARIABLE — left at zero here; PF, ESI, PT, TDS and overtime
 *                             are computed by the payroll run against actual
 *                             wages, not frozen into the structure (§65)
 */
export async function resolveStructureItems(
  tenantId: string,
  items: StructureItemInput[],
  conn: DbLike = db,
): Promise<{ items: ResolvedItem[]; totals: StructureTotals }> {
  if (items.length === 0) throw new ConflictError('A salary structure needs at least one component');

  const ids = [...new Set(items.map((i) => i.componentId))];
  const components = await conn
    .select()
    .from(salaryComponents)
    .where(and(eq(salaryComponents.tenantId, tenantId), isNull(salaryComponents.deletedAt)));

  const byId = new Map(components.filter((c) => ids.includes(c.id)).map((c) => [c.id, c]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) throw new NotFoundError('Salary component');

  const resolved: ResolvedItem[] = items.map((input, index) => {
    const c = byId.get(input.componentId)!;
    return {
      componentId: c.id,
      componentCode: c.code,
      componentName: c.name,
      componentType: c.componentType as 'EARNING' | 'DEDUCTION',
      calculationType: input.calculationType,
      percentage: input.percentage ?? null,
      amount: 0,
      isEmployerContribution: c.isEmployerContribution,
      partOfPfWages: c.partOfPfWages,
      partOfEsiWages: c.partOfEsiWages,
      proRataOnLop: c.proRataOnLop,
      displayOrder: input.displayOrder ?? c.displayOrder ?? index,
    };
  });

  const inputByComponent = new Map(items.map((i) => [i.componentId, i]));

  // Pass 1 — fixed amounts.
  for (const item of resolved) {
    if (item.calculationType === 'FIXED') {
      item.amount = round2(num(inputByComponent.get(item.componentId)?.amount));
    }
  }

  const basic = resolved.find((i) => i.componentCode.toUpperCase() === BASIC_CODE)?.amount ?? 0;
  if (resolved.some((i) => i.calculationType === 'PERCENT_OF_BASIC') && basic <= 0) {
    throw new ConflictError(
      `A component is set as a percentage of basic, but there is no "${BASIC_CODE}" component with an amount in this structure`,
    );
  }

  // Pass 2 — percentages of basic.
  for (const item of resolved) {
    if (item.calculationType === 'PERCENT_OF_BASIC') {
      item.amount = round2((basic * num(item.percentage)) / 100);
    }
  }

  const earningsSoFar = () =>
    round2(
      resolved
        .filter((i) => i.componentType === 'EARNING' && !i.isEmployerContribution)
        .reduce((sum, i) => sum + i.amount, 0),
    );

  // Pass 3 — percentages of CTC, measured on what is known so far.
  const baseForCtc = earningsSoFar();
  for (const item of resolved) {
    if (item.calculationType === 'PERCENT_OF_CTC') {
      item.amount = round2((baseForCtc * num(item.percentage)) / 100);
    }
  }

  // Pass 4 — percentages of gross, excluding themselves.
  const baseForGross = earningsSoFar();
  for (const item of resolved) {
    if (item.calculationType === 'PERCENT_OF_GROSS') {
      item.amount = round2((baseForGross * num(item.percentage)) / 100);
    }
  }

  // STATUTORY and VARIABLE stay at zero — see the note above.

  const grossEarnings = round2(
    resolved.filter((i) => i.componentType === 'EARNING' && !i.isEmployerContribution).reduce((s, i) => s + i.amount, 0),
  );
  const totalDeductions = round2(
    resolved.filter((i) => i.componentType === 'DEDUCTION' && !i.isEmployerContribution).reduce((s, i) => s + i.amount, 0),
  );
  const employerContributions = round2(resolved.filter((i) => i.isEmployerContribution).reduce((s, i) => s + i.amount, 0));

  return {
    items: resolved.sort((a, b) => a.displayOrder - b.displayOrder),
    totals: {
      grossEarnings,
      totalDeductions,
      employerContributions,
      netSalary: round2(grossEarnings - totalDeductions),
      ctc: round2(grossEarnings + employerContributions),
    },
  };
}

/** Every structure an employee has ever had, newest first (§21 salary history). */
export async function listStructures(tenantId: string, employeeId: string) {
  const rows = await db
    .select()
    .from(salaryStructures)
    .where(
      and(
        eq(salaryStructures.tenantId, tenantId),
        eq(salaryStructures.employeeId, employeeId),
        isNull(salaryStructures.deletedAt),
      ),
    )
    .orderBy(desc(salaryStructures.effectiveFrom), desc(salaryStructures.createdAt));

  return rows;
}

export async function getStructureById(tenantId: string, id: string) {
  const [structure] = await db
    .select()
    .from(salaryStructures)
    .where(and(eq(salaryStructures.tenantId, tenantId), eq(salaryStructures.id, id), isNull(salaryStructures.deletedAt)))
    .limit(1);
  if (!structure) throw new NotFoundError('Salary structure');

  const items = await db
    .select()
    .from(salaryStructureItems)
    .where(eq(salaryStructureItems.structureId, id))
    .orderBy(asc(salaryStructureItems.displayOrder));

  return { ...structure, items };
}

/**
 * The structure in force on a given date — what payroll asks for.
 *
 * Matched on the effective window rather than on "latest", so running a
 * back-dated payroll for April picks April's structure even when three
 * revisions have happened since.
 */
export async function getStructureOnDate(tenantId: string, employeeId: string, onDate: string, conn: DbLike = db) {
  const [structure] = await conn
    .select()
    .from(salaryStructures)
    .where(
      and(
        eq(salaryStructures.tenantId, tenantId),
        eq(salaryStructures.employeeId, employeeId),
        isNull(salaryStructures.deletedAt),
        or(eq(salaryStructures.status, 'ACTIVE'), eq(salaryStructures.status, 'SUPERSEDED')),
        lte(salaryStructures.effectiveFrom, onDate),
        or(isNull(salaryStructures.effectiveTo), sql`${salaryStructures.effectiveTo} >= ${onDate}`),
      ),
    )
    .orderBy(desc(salaryStructures.effectiveFrom))
    .limit(1);

  return structure ?? null;
}

async function assertEmployee(tenantId: string, employeeId: string, conn: DbLike) {
  const [row] = await conn
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.tenantId, tenantId), eq(employees.id, employeeId), isNull(employees.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Employee');
}

export interface CreateStructureInput {
  employeeId: string;
  effectiveFrom: string;
  items: StructureItemInput[];
  revisionReason?: 'INITIAL' | 'INCREMENT' | 'PROMOTION' | 'REVISION' | 'DESIGNATION_CHANGE' | 'GRADE_CHANGE' | 'TRANSFER' | 'CORRECTION';
  remarks?: string | null;
}

/**
 * Creates the employee's salary structure, superseding whatever was in force.
 *
 * Both halves happen in one transaction and the previous row is locked first:
 * two revisions landing together would otherwise both close the old structure
 * and both leave themselves open, and the partial unique index would then
 * reject one of them — better to serialise than to fail.
 */
export async function createStructure(tenantId: string, input: CreateStructureInput, userId: string | null) {
  return db.transaction(async (tx) => {
    await assertEmployee(tenantId, input.employeeId, tx);

    const [current] = await tx
      .select()
      .from(salaryStructures)
      .where(
        and(
          eq(salaryStructures.tenantId, tenantId),
          eq(salaryStructures.employeeId, input.employeeId),
          eq(salaryStructures.status, 'ACTIVE'),
          isNull(salaryStructures.effectiveTo),
          isNull(salaryStructures.deletedAt),
        ),
      )
      .limit(1)
      .for('update');

    if (current && current.effectiveFrom >= input.effectiveFrom) {
      throw new ConflictError(
        `This employee already has a structure effective ${current.effectiveFrom}. A revision must start after it.`,
      );
    }

    const { items, totals } = await resolveStructureItems(tenantId, input.items, tx);
    const isRevision = Boolean(current);
    const reason = input.revisionReason ?? (isRevision ? 'REVISION' : 'INITIAL');

    // Close the outgoing structure the day before the new one starts.
    if (current) {
      const dayBefore = new Date(input.effectiveFrom);
      dayBefore.setDate(dayBefore.getDate() - 1);
      await tx
        .update(salaryStructures)
        .set({
          status: 'SUPERSEDED',
          effectiveTo: dayBefore.toISOString().slice(0, 10),
          updatedBy: userId,
          updatedAt: new Date(),
        })
        .where(eq(salaryStructures.id, current.id));
    }

    const revisionNumber = isRevision ? await nextDocumentNumber(tx, tenantId, 'SALARY_REVISION') : null;

    const [structure] = await tx
      .insert(salaryStructures)
      .values({
        tenantId,
        employeeId: input.employeeId,
        revisionNumber,
        effectiveFrom: input.effectiveFrom,
        status: 'ACTIVE',
        revisionReason: reason,
        remarks: input.remarks ?? null,
        grossEarnings: String(totals.grossEarnings),
        totalDeductions: String(totals.totalDeductions),
        employerContributions: String(totals.employerContributions),
        netSalary: String(totals.netSalary),
        ctc: String(totals.ctc),
        previousStructureId: current?.id ?? null,
        approvedBy: userId,
        approvedAt: new Date(),
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();

    await tx.insert(salaryStructureItems).values(
      items.map((item) => ({
        tenantId,
        structureId: structure!.id,
        componentId: item.componentId,
        componentCode: item.componentCode,
        componentName: item.componentName,
        componentType: item.componentType,
        calculationType: item.calculationType,
        percentage: item.percentage === null ? null : String(item.percentage),
        amount: String(item.amount),
        isEmployerContribution: item.isEmployerContribution,
        partOfPfWages: item.partOfPfWages,
        partOfEsiWages: item.partOfEsiWages,
        proRataOnLop: item.proRataOnLop,
        displayOrder: item.displayOrder,
      })),
    );

    if (isRevision && current && revisionNumber) {
      await tx.insert(salaryRevisions).values({
        tenantId,
        employeeId: input.employeeId,
        revisionNumber,
        previousStructureId: current.id,
        newStructureId: structure!.id,
        effectiveFrom: input.effectiveFrom,
        reason,
        remarks: input.remarks ?? null,
        previousCtc: current.ctc,
        newCtc: String(totals.ctc),
        approvedBy: userId,
        approvedAt: new Date(),
        createdBy: userId,
      });
    }

    return structure!;
  });
}

/** The revision history for an employee, newest first (§22). */
export async function listRevisions(tenantId: string, employeeId: string) {
  const rows = await db
    .select()
    .from(salaryRevisions)
    .where(and(eq(salaryRevisions.tenantId, tenantId), eq(salaryRevisions.employeeId, employeeId)))
    .orderBy(desc(salaryRevisions.effectiveFrom));

  // The delta is derived here rather than stored, so every caller shows the same
  // figure and a corrected CTC can never leave a stale percentage behind it.
  return rows.map((row) => {
    const previous = num(row.previousCtc);
    const next = num(row.newCtc);
    return {
      ...row,
      changeAmount: round2(next - previous),
      changePercent: previous > 0 ? round2(((next - previous) / previous) * 100) : null,
    };
  });
}
