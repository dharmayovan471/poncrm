import { and, asc, count, eq, isNull, ne, type SQL } from 'drizzle-orm';
import type { CreateFinancialYearInput, FinancialYearListQuery, UpdateFinancialYearInput } from '@pon/shared';
import { db, financialYears, numberSeries } from '../db';
import { ConflictError, NotFoundError, isUniqueViolation } from '@/lib/http';
import type { DbLike } from './number-series.service';

export async function listFinancialYears(tenantId: string, query: FinancialYearListQuery) {
  const conditions: SQL[] = [eq(financialYears.tenantId, tenantId), isNull(financialYears.deletedAt)];
  if (query.isActive !== undefined) conditions.push(eq(financialYears.isActive, query.isActive));

  const where = and(...conditions);
  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(financialYears)
      .where(where)
      .orderBy(asc(financialYears.startDate))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(financialYears).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getFinancialYearById(tenantId: string, id: string) {
  const [row] = await db
    .select()
    .from(financialYears)
    .where(and(eq(financialYears.id, id), eq(financialYears.tenantId, tenantId), isNull(financialYears.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Financial year');
  return row;
}

/**
 * The FY governing "today" for a tenant, preferring the explicitly-flagged current one.
 *
 * Accepts an optional transaction handle — `allocateDocumentNumber` calls this
 * from inside its own `db.transaction`, and reusing that same connection
 * instead of borrowing a second one from the pool is what keeps a burst of
 * concurrent document creates from deadlocking the (small, default-sized)
 * connection pool: each concurrent caller would otherwise hold its `tx`
 * connection open while waiting on a second connection that never frees up
 * because every other concurrent caller is doing the same thing.
 */
export async function getCurrentFinancialYear(tenantId: string, conn: DbLike = db) {
  const [current] = await conn
    .select()
    .from(financialYears)
    .where(and(eq(financialYears.tenantId, tenantId), eq(financialYears.isCurrent, true), isNull(financialYears.deletedAt)))
    .limit(1);
  return current ?? null;
}

/** Overlap = one FY's range intersects another's, i.e. NOT (existing ends before new starts OR existing starts after new ends). */
async function assertNoOverlap(tenantId: string, startDate: string, endDate: string, excludeId?: string) {
  if (new Date(startDate) >= new Date(endDate)) {
    throw new ConflictError('Start date must be before end date');
  }
  const conditions: SQL[] = [eq(financialYears.tenantId, tenantId), isNull(financialYears.deletedAt)];
  if (excludeId) conditions.push(ne(financialYears.id, excludeId));

  const candidates = await db.select().from(financialYears).where(and(...conditions));
  const newStart = new Date(startDate).getTime();
  const newEnd = new Date(endDate).getTime();
  const overlap = candidates.find((fy) => {
    const existingStart = new Date(fy.startDate).getTime();
    const existingEnd = new Date(fy.endDate).getTime();
    return existingStart <= newEnd && newStart <= existingEnd;
  });
  if (overlap) {
    throw new ConflictError(`This date range overlaps with "${overlap.name}" (${overlap.startDate} to ${overlap.endDate})`);
  }
}

export async function createFinancialYear(tenantId: string, input: CreateFinancialYearInput, createdBy: string) {
  await assertNoOverlap(tenantId, input.startDate, input.endDate);

  return db.transaction(async (tx) => {
    if (input.isCurrent) await demoteOtherCurrent(tx, tenantId);

    try {
      const [row] = await tx
        .insert(financialYears)
        .values({
          tenantId,
          name: input.name,
          description: input.description,
          startDate: input.startDate,
          endDate: input.endDate,
          isCurrent: input.isCurrent,
          isActive: input.isActive,
          createdBy,
        })
        .returning();
      if (!row) throw new Error('Failed to create financial year');
      return row;
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictError(`Description "${input.description}" is already in use`);
      throw error;
    }
  });
}

export async function updateFinancialYear(tenantId: string, id: string, input: UpdateFinancialYearInput, updatedBy: string) {
  const existing = await getFinancialYearById(tenantId, id);
  if (input.startDate || input.endDate) {
    await assertNoOverlap(tenantId, input.startDate ?? existing.startDate, input.endDate ?? existing.endDate, id);
  }

  try {
    const [updated] = await db
      .update(financialYears)
      .set({ ...input, updatedBy, updatedAt: new Date() })
      .where(and(eq(financialYears.id, id), eq(financialYears.tenantId, tenantId)))
      .returning();
    return { before: existing, after: updated! };
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`Description "${input.description}" is already in use`);
    throw error;
  }
}

/** Demotes the incumbent current FY; the DB allows only one via a partial unique index. */
async function demoteOtherCurrent(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], tenantId: string, keepId?: string) {
  const conditions: SQL[] = [eq(financialYears.tenantId, tenantId), eq(financialYears.isCurrent, true)];
  if (keepId) conditions.push(ne(financialYears.id, keepId));
  await tx.update(financialYears).set({ isCurrent: false, updatedAt: new Date() }).where(and(...conditions));
}

export async function setCurrentFinancialYear(tenantId: string, id: string, updatedBy: string) {
  await getFinancialYearById(tenantId, id);
  return db.transaction(async (tx) => {
    await demoteOtherCurrent(tx, tenantId, id);
    const [updated] = await tx
      .update(financialYears)
      .set({ isCurrent: true, updatedBy, updatedAt: new Date() })
      .where(and(eq(financialYears.id, id), eq(financialYears.tenantId, tenantId)))
      .returning();
    return updated!;
  });
}

export async function deleteFinancialYear(tenantId: string, id: string, deletedBy: string) {
  const existing = await getFinancialYearById(tenantId, id);

  // A sequence row for this FY exists at all means at least one document has been numbered under it —
  // `allocateDocumentNumber` seeds and increments the row in the same call, never separately.
  const [inUse] = await db
    .select({ id: numberSeries.id })
    .from(numberSeries)
    .where(and(eq(numberSeries.tenantId, tenantId), eq(numberSeries.financialYearId, id)))
    .limit(1);
  if (inUse) throw new ConflictError('This financial year has document numbers allocated under it and cannot be deleted');

  await db
    .update(financialYears)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date(), isCurrent: false })
    .where(and(eq(financialYears.id, id), eq(financialYears.tenantId, tenantId)));

  return existing;
}
