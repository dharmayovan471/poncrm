import { and, asc, count, eq, ilike, isNull, or, type SQL } from 'drizzle-orm';
import type { CreateBranchInput, UpdateBranchInput } from '@pon/shared';
import { branches, db, employees } from '../db';
import { ConflictError, NotFoundError, isUniqueViolation } from '@/lib/http';

function notDeleted() {
  return isNull(branches.deletedAt);
}

export interface BranchListQuery {
  search?: string;
  isActive?: boolean;
  page: number;
  pageSize: number;
}

export async function listBranches(tenantId: string, query: BranchListQuery) {
  const conditions: SQL[] = [eq(branches.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(or(ilike(branches.name, `%${query.search}%`), ilike(branches.code, `%${query.search}%`))!);
  }
  if (query.isActive !== undefined) conditions.push(eq(branches.isActive, query.isActive));
  const where = and(...conditions);

  const [rows, totalRows] = await Promise.all([
    db.select().from(branches).where(where).orderBy(asc(branches.name)).limit(query.pageSize).offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(branches).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items: rows, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getBranchById(tenantId: string, id: string) {
  const [row] = await db.select().from(branches).where(and(eq(branches.id, id), eq(branches.tenantId, tenantId), notDeleted())).limit(1);
  if (!row) throw new NotFoundError('Branch');
  return row;
}

export async function createBranch(tenantId: string, input: CreateBranchInput, createdBy: string) {
  try {
    const [row] = await db.insert(branches).values({ ...input, tenantId, createdBy }).returning();
    return row!;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`Branch code "${input.code}" is already in use`);
    throw error;
  }
}

export async function updateBranch(tenantId: string, id: string, input: UpdateBranchInput, updatedBy: string) {
  const existing = await getBranchById(tenantId, id);
  try {
    const [updated] = await db
      .update(branches)
      .set({ ...input, updatedBy, updatedAt: new Date() })
      .where(and(eq(branches.id, id), eq(branches.tenantId, tenantId)))
      .returning();
    return { before: existing, after: updated! };
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError('That branch code is already in use');
    throw error;
  }
}

export async function deleteBranch(tenantId: string, id: string, deletedBy: string) {
  const existing = await getBranchById(tenantId, id);

  const [referenced] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.tenantId, tenantId), eq(employees.branchId, id), isNull(employees.deletedAt)))
    .limit(1);
  if (referenced) throw new ConflictError('This branch has employees assigned to it — reassign them first');

  await db
    .update(branches)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(branches.id, id), eq(branches.tenantId, tenantId)));
  return existing;
}
