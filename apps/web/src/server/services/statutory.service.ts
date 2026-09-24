import { and, asc, desc, eq, gte, isNull, lte, or, sql } from 'drizzle-orm';
import type { StatutorySlab } from '@pon/db';
import type {
  CreateStatutoryFormApplicabilityInput,
  StatutoryFormApplicabilityQuery,
  UpdateStatutoryFormApplicabilityInput,
} from '@pon/shared';

import { db, statutoryFormApplicability, statutoryRates, statutorySettings } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';
import type { DbLike } from './number-series.service';

/**
 * Statutory deductions (spec §31, §35).
 *
 * No rate, ceiling or slab is written into this file. Everything comes from
 * `hr_statutory_rates`, effective-dated, so a change in legislation is a row
 * somebody enters rather than a release somebody waits for — and so a payroll
 * re-run for last March uses last March's rates.
 *
 * A deduction that is switched on but has no rate effective for the period is
 * an error the payroll run reports, never a silent zero.
 */

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Rounds to the configured step: 1 for whole rupees, 0.01 for paise. */
function roundTo(value: number, step: number): number {
  if (step <= 0) return Math.round(value * 100) / 100;
  return Math.round(value / step) * step;
}

export type StatutoryType = 'PF' | 'ESI' | 'PT' | 'TDS' | 'LWF';
export type StatutoryRateRow = typeof statutoryRates.$inferSelect;

export interface StatutoryResult {
  type: StatutoryType;
  /** Deducted from the employee. */
  employeeAmount: number;
  /** Paid by the company on top of gross. */
  employerAmount: number;
  /** The wage the calculation was applied to. */
  wageBase: number;
  /** How the figure was arrived at, for the payslip. */
  note: string;
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export async function getStatutorySettings(tenantId: string, conn: DbLike = db) {
  const [row] = await conn.select().from(statutorySettings).where(eq(statutorySettings.tenantId, tenantId)).limit(1);
  return (
    row ?? {
      id: null,
      tenantId,
      pfEnabled: false,
      esiEnabled: false,
      ptEnabled: false,
      tdsEnabled: false,
      lwfEnabled: false,
      defaultStateCode: null,
      pfEstablishmentCode: null,
      esiEstablishmentCode: null,
      tanNumber: null,
    }
  );
}

export async function updateStatutorySettings(
  tenantId: string,
  input: Partial<typeof statutorySettings.$inferInsert>,
  userId: string | null,
) {
  const [existing] = await db.select({ id: statutorySettings.id }).from(statutorySettings).where(eq(statutorySettings.tenantId, tenantId)).limit(1);
  if (existing) {
    const [row] = await db
      .update(statutorySettings)
      .set({ ...input, updatedBy: userId, updatedAt: new Date() })
      .where(eq(statutorySettings.id, existing.id))
      .returning();
    return row!;
  }
  const [row] = await db
    .insert(statutorySettings)
    .values({ ...input, tenantId, createdBy: userId, updatedBy: userId })
    .returning();
  return row!;
}

/* ------------------------------------------------------------------ */
/* Rates                                                               */
/* ------------------------------------------------------------------ */

export async function listRates(tenantId: string, type?: StatutoryType) {
  const conditions = [eq(statutoryRates.tenantId, tenantId), isNull(statutoryRates.deletedAt)];
  if (type) conditions.push(eq(statutoryRates.statutoryType, type));
  return db
    .select()
    .from(statutoryRates)
    .where(and(...conditions))
    .orderBy(asc(statutoryRates.statutoryType), desc(statutoryRates.effectiveFrom));
}

/**
 * The rate in force on a date.
 *
 * Matched on the effective window rather than "the latest", so a payroll re-run
 * for an earlier month picks that month's rate even after three changes since.
 */
export async function getRateOnDate(
  tenantId: string,
  type: StatutoryType,
  onDate: string,
  stateCode: string | null,
  conn: DbLike = db,
): Promise<StatutoryRateRow | null> {
  const conditions = [
    eq(statutoryRates.tenantId, tenantId),
    eq(statutoryRates.statutoryType, type),
    isNull(statutoryRates.deletedAt),
    lte(statutoryRates.effectiveFrom, onDate),
    or(isNull(statutoryRates.effectiveTo), gte(statutoryRates.effectiveTo, onDate)),
  ];

  // A state-specific rate wins over a generic one; PT and LWF vary by state,
  // PF and ESI do not, and both shapes go through the same lookup.
  if (stateCode) {
    const [specific] = await conn
      .select()
      .from(statutoryRates)
      .where(and(...conditions, eq(statutoryRates.stateCode, stateCode)))
      .limit(1);
    if (specific) return specific;
  }

  const [generic] = await conn
    .select()
    .from(statutoryRates)
    .where(and(...conditions, isNull(statutoryRates.stateCode)))
    .limit(1);
  return generic ?? null;
}

/**
 * Records a new rate, closing the one it replaces.
 *
 * The same immutable-version shape as salary structures: the previous rate is
 * closed the day before and kept, because a payslip issued under it must
 * continue to reconcile.
 */
export async function createRate(
  tenantId: string,
  input: {
    statutoryType: StatutoryType;
    stateCode?: string | null;
    effectiveFrom: string;
    employeeRate?: number | null;
    employerRate?: number | null;
    wageCeiling?: number | null;
    capAtCeiling?: boolean;
    eligibilityCeiling?: number | null;
    slabs?: StatutorySlab[];
    monthOverrides?: Record<string, number>;
    standardDeduction?: number | null;
    rounding?: number;
    notes?: string | null;
  },
  userId: string | null,
) {
  return db.transaction(async (tx) => {
    const stateCode = input.stateCode ?? null;

    const [current] = await tx
      .select()
      .from(statutoryRates)
      .where(
        and(
          eq(statutoryRates.tenantId, tenantId),
          eq(statutoryRates.statutoryType, input.statutoryType),
          stateCode ? eq(statutoryRates.stateCode, stateCode) : isNull(statutoryRates.stateCode),
          isNull(statutoryRates.effectiveTo),
          isNull(statutoryRates.deletedAt),
        ),
      )
      .limit(1)
      .for('update');

    if (current) {
      if (current.effectiveFrom >= input.effectiveFrom) {
        throw new ConflictError(
          `A ${input.statutoryType} rate is already effective from ${current.effectiveFrom}. A new rate must start after that.`,
        );
      }
      const dayBefore = new Date(`${input.effectiveFrom}T00:00:00Z`);
      dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
      await tx
        .update(statutoryRates)
        .set({ effectiveTo: dayBefore.toISOString().slice(0, 10), updatedBy: userId, updatedAt: new Date() })
        .where(eq(statutoryRates.id, current.id));
    }

    const [row] = await tx
      .insert(statutoryRates)
      .values({
        tenantId,
        statutoryType: input.statutoryType,
        stateCode,
        effectiveFrom: input.effectiveFrom,
        employeeRate: input.employeeRate == null ? null : String(input.employeeRate),
        employerRate: input.employerRate == null ? null : String(input.employerRate),
        wageCeiling: input.wageCeiling == null ? null : String(input.wageCeiling),
        capAtCeiling: input.capAtCeiling ?? true,
        eligibilityCeiling: input.eligibilityCeiling == null ? null : String(input.eligibilityCeiling),
        slabs: input.slabs ?? [],
        monthOverrides: input.monthOverrides ?? {},
        standardDeduction: input.standardDeduction == null ? null : String(input.standardDeduction),
        rounding: String(input.rounding ?? 1),
        notes: input.notes ?? null,
        createdBy: userId,
        updatedBy: userId,
      })
      .returning();
    return row!;
  });
}

/* ------------------------------------------------------------------ */
/* Calculation                                                         */
/* ------------------------------------------------------------------ */

/**
 * Provident fund.
 *
 * The wage base is the sum of components flagged as counting toward PF wages —
 * which components those are is a per-component setting, not a rule here. The
 * ceiling caps the *base*, so a higher salary contributes the same as one at
 * the ceiling, unless the rate says otherwise.
 */
export function calculatePf(rate: StatutoryRateRow, pfWages: number): StatutoryResult {
  const ceiling = rate.wageCeiling === null ? null : num(rate.wageCeiling);
  const base = ceiling !== null && rate.capAtCeiling ? Math.min(pfWages, ceiling) : pfWages;
  const step = num(rate.rounding);

  const employeeAmount = roundTo((base * num(rate.employeeRate)) / 100, step);
  const employerAmount = roundTo((base * num(rate.employerRate)) / 100, step);

  const capNote = ceiling !== null && rate.capAtCeiling && pfWages > ceiling ? `, capped at the ceiling of ${ceiling}` : '';
  return {
    type: 'PF',
    employeeAmount,
    employerAmount,
    wageBase: base,
    note: `${rate.employeeRate}% of PF wages ${base.toFixed(2)}${capNote}`,
  };
}

/**
 * Employees' state insurance.
 *
 * Eligibility is tested on gross, not on the ESI wage base: somebody earning
 * above the threshold is outside the scheme entirely rather than contributing
 * on a reduced figure.
 */
export function calculateEsi(rate: StatutoryRateRow, esiWages: number, gross: number): StatutoryResult {
  const eligibility = rate.eligibilityCeiling === null ? null : num(rate.eligibilityCeiling);
  if (eligibility !== null && gross > eligibility) {
    return {
      type: 'ESI',
      employeeAmount: 0,
      employerAmount: 0,
      wageBase: 0,
      note: `Not applicable — gross ${gross.toFixed(2)} is above the eligibility ceiling of ${eligibility}`,
    };
  }

  const step = num(rate.rounding);
  return {
    type: 'ESI',
    employeeAmount: roundTo((esiWages * num(rate.employeeRate)) / 100, step),
    employerAmount: roundTo((esiWages * num(rate.employerRate)) / 100, step),
    wageBase: esiWages,
    note: `${rate.employeeRate}% of ESI wages ${esiWages.toFixed(2)}`,
  };
}

/**
 * Professional tax.
 *
 * A flat charge for whichever slab the month's gross falls into, with an
 * optional override for a particular month — several states levy a different
 * amount once a year, and expressing that as a slab table per month would be
 * twelve times the configuration for one difference.
 */
export function calculatePt(rate: StatutoryRateRow, gross: number, month: number): StatutoryResult {
  const override = rate.monthOverrides?.[String(month)];
  if (override !== undefined) {
    return {
      type: 'PT',
      employeeAmount: roundTo(num(override), num(rate.rounding)),
      employerAmount: 0,
      wageBase: gross,
      note: `Fixed amount for month ${month}`,
    };
  }

  const slab = findSlab(rate.slabs ?? [], gross);
  if (!slab) {
    return { type: 'PT', employeeAmount: 0, employerAmount: 0, wageBase: gross, note: `No slab covers a gross of ${gross.toFixed(2)}` };
  }

  const amount = slab.amount ?? (slab.percent ? (gross * slab.percent) / 100 : 0);
  const upper = slab.toAmount === null ? 'and above' : `to ${slab.toAmount}`;
  return {
    type: 'PT',
    employeeAmount: roundTo(amount, num(rate.rounding)),
    employerAmount: 0,
    wageBase: gross,
    note: `Slab ${slab.fromAmount} ${upper} on gross ${gross.toFixed(2)}`,
  };
}

/**
 * Tax deducted at source, as a monthly instalment.
 *
 * The month's gross is projected across the year, the standard deduction is
 * taken off, the slabs are applied progressively, and the result is divided by
 * twelve. This is a projection, not a computed liability: it deliberately
 * ignores investment declarations, other income and previous employment, none
 * of which this module holds. The payslip note says as much, so nobody mistakes
 * it for a final figure.
 */
export function calculateTds(rate: StatutoryRateRow, monthlyGross: number, monthsRemaining = 12): StatutoryResult {
  const annual = monthlyGross * 12;
  const standard = rate.standardDeduction === null ? 0 : num(rate.standardDeduction);
  const taxable = Math.max(0, annual - standard);

  let tax = 0;
  for (const slab of rate.slabs ?? []) {
    const upper = slab.toAmount === null ? Number.POSITIVE_INFINITY : slab.toAmount;
    if (taxable <= slab.fromAmount) continue;
    // Progressive: each band is charged only on the part of income inside it.
    const inBand = Math.min(taxable, upper) - slab.fromAmount;
    if (inBand <= 0) continue;
    tax += slab.percent ? (inBand * slab.percent) / 100 : (slab.amount ?? 0);
  }

  const monthly = monthsRemaining > 0 ? tax / monthsRemaining : 0;
  return {
    type: 'TDS',
    employeeAmount: roundTo(monthly, num(rate.rounding)),
    employerAmount: 0,
    wageBase: taxable,
    note: `Projected annual taxable ${taxable.toFixed(2)} after standard deduction ${standard}, spread over ${monthsRemaining} month(s). Excludes declarations.`,
  };
}

/** Labour welfare fund — a flat amount, usually levied in one or two months. */
export function calculateLwf(rate: StatutoryRateRow, gross: number, month: number): StatutoryResult {
  const override = rate.monthOverrides?.[String(month)];
  if (override === undefined) {
    return { type: 'LWF', employeeAmount: 0, employerAmount: 0, wageBase: gross, note: `Not levied in month ${month}` };
  }
  const step = num(rate.rounding);
  return {
    type: 'LWF',
    employeeAmount: roundTo(num(override), step),
    employerAmount: roundTo((num(override) * num(rate.employerRate ?? 0)) / 100, step),
    wageBase: gross,
    note: `Fixed contribution for month ${month}`,
  };
}

function findSlab(slabs: StatutorySlab[], amount: number): StatutorySlab | null {
  for (const slab of slabs) {
    const upper = slab.toAmount === null ? Number.POSITIVE_INFINITY : slab.toAmount;
    if (amount >= slab.fromAmount && amount <= upper) return slab;
  }
  return null;
}

/**
 * Checks that every enabled deduction has a rate covering the period.
 *
 * Called before a payroll run calculates, so "PF is on but nobody has entered
 * the rate" is reported as an error rather than appearing as a month where
 * nobody paid any PF.
 */
export async function missingRates(tenantId: string, periodStart: string, conn: DbLike = db): Promise<string[]> {
  const settings = await getStatutorySettings(tenantId, conn);
  const state = settings.defaultStateCode;

  const checks: [boolean, StatutoryType, string | null][] = [
    [settings.pfEnabled, 'PF', null],
    [settings.esiEnabled, 'ESI', null],
    [settings.ptEnabled, 'PT', state],
    [settings.tdsEnabled, 'TDS', null],
    [settings.lwfEnabled, 'LWF', state],
  ];

  const missing: string[] = [];
  for (const [enabled, type, stateCode] of checks) {
    if (!enabled) continue;
    const rate = await getRateOnDate(tenantId, type, periodStart, stateCode, conn);
    if (!rate) missing.push(type);
  }
  return missing;
}

/* ------------------------------------------------------------------ */
/* Statutory form applicability                                       */
/* ------------------------------------------------------------------ */

function notDeletedApplicability() {
  return isNull(statutoryFormApplicability.deletedAt);
}

export async function listStatutoryFormApplicability(tenantId: string, query: StatutoryFormApplicabilityQuery) {
  const conditions = [eq(statutoryFormApplicability.tenantId, tenantId), notDeletedApplicability()];
  if (query.establishmentType) conditions.push(eq(statutoryFormApplicability.establishmentType, query.establishmentType));
  if (query.isActive !== undefined) conditions.push(eq(statutoryFormApplicability.isActive, query.isActive));
  if (query.asOf) {
    conditions.push(
      and(
        lte(statutoryFormApplicability.effectiveFrom, query.asOf),
        or(isNull(statutoryFormApplicability.effectiveTo), gte(statutoryFormApplicability.effectiveTo, query.asOf))!,
      )!,
    );
  }
  const where = and(...conditions);

  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(statutoryFormApplicability)
      .where(where)
      .orderBy(asc(statutoryFormApplicability.establishmentType), asc(statutoryFormApplicability.formCode))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: sql<number>`count(*)` }).from(statutoryFormApplicability).where(where),
  ]);
  const total = Number(totalRows[0]?.total ?? 0);
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

/** Every form currently in force (`asOf` defaults to today) — what `/hrms/reports/statutory` actually renders. */
export async function listApplicableStatutoryForms(tenantId: string, asOf?: string) {
  const today = asOf ?? new Date().toISOString().slice(0, 10);
  return db
    .select()
    .from(statutoryFormApplicability)
    .where(
      and(
        eq(statutoryFormApplicability.tenantId, tenantId),
        notDeletedApplicability(),
        eq(statutoryFormApplicability.isActive, true),
        lte(statutoryFormApplicability.effectiveFrom, today),
        or(isNull(statutoryFormApplicability.effectiveTo), gte(statutoryFormApplicability.effectiveTo, today))!,
      ),
    )
    .orderBy(asc(statutoryFormApplicability.establishmentType), asc(statutoryFormApplicability.formCode));
}

export async function getStatutoryFormApplicabilityById(tenantId: string, id: string) {
  const [row] = await db
    .select()
    .from(statutoryFormApplicability)
    .where(and(eq(statutoryFormApplicability.id, id), eq(statutoryFormApplicability.tenantId, tenantId), notDeletedApplicability()))
    .limit(1);
  if (!row) throw new NotFoundError('Statutory form');
  return row;
}

export async function createStatutoryFormApplicability(tenantId: string, input: CreateStatutoryFormApplicabilityInput, createdBy: string) {
  const [row] = await db.insert(statutoryFormApplicability).values({ ...input, tenantId, createdBy }).returning();
  return row!;
}

export async function updateStatutoryFormApplicability(
  tenantId: string,
  id: string,
  input: UpdateStatutoryFormApplicabilityInput,
  updatedBy: string,
) {
  await getStatutoryFormApplicabilityById(tenantId, id);
  const [updated] = await db
    .update(statutoryFormApplicability)
    .set({ ...input, updatedBy, updatedAt: new Date() })
    .where(and(eq(statutoryFormApplicability.id, id), eq(statutoryFormApplicability.tenantId, tenantId)))
    .returning();
  return updated!;
}

export async function deleteStatutoryFormApplicability(tenantId: string, id: string, updatedBy: string) {
  const existing = await getStatutoryFormApplicabilityById(tenantId, id);
  await db
    .update(statutoryFormApplicability)
    .set({ deletedAt: new Date(), updatedBy, updatedAt: new Date() })
    .where(and(eq(statutoryFormApplicability.id, id), eq(statutoryFormApplicability.tenantId, tenantId)));
  return existing;
}
