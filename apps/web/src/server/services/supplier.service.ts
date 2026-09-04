import { and, asc, count, desc, eq, ilike, isNull, ne, or } from 'drizzle-orm';
import type { CreateSupplierInput, SupplierListQuery, UpdateSupplierInput } from '@pon/shared';
import { db, suppliers } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';

function notDeleted() {
  return isNull(suppliers.deletedAt);
}

/** Empty strings arrive from optional form fields; store NULL rather than ''. */
function blankToUndefined<T extends Record<string, unknown>>(input: T): T {
  const out = { ...input };
  for (const [key, value] of Object.entries(out)) {
    if (value === '') (out as Record<string, unknown>)[key] = undefined;
  }
  return out;
}

async function assertCodeAvailable(tenantId: string, supplierCode: string, excludeId?: string) {
  const conditions = [eq(suppliers.tenantId, tenantId), eq(suppliers.supplierCode, supplierCode), notDeleted()];
  if (excludeId) conditions.push(ne(suppliers.id, excludeId));
  const existing = await db.query.suppliers.findFirst({ where: and(...conditions) });
  if (existing) throw new ConflictError(`Supplier code "${supplierCode}" is already in use`);
}

/** Soft duplicate signal on name or GST — surfaced as a confirmable warning, not a hard block. */
export async function findDuplicateSupplier(tenantId: string, supplierName: string, gstNumber?: string) {
  const matches = [ilike(suppliers.supplierName, supplierName)];
  if (gstNumber) matches.push(eq(suppliers.gstNumber, gstNumber));
  return db.query.suppliers.findFirst({
    where: and(eq(suppliers.tenantId, tenantId), notDeleted(), or(...matches)),
  });
}

export function buildSupplierFilters(tenantId: string, query: Partial<SupplierListQuery>) {
  const conditions = [eq(suppliers.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(
      or(
        ilike(suppliers.supplierName, `%${query.search}%`),
        ilike(suppliers.supplierCode, `%${query.search}%`),
        ilike(suppliers.contactPerson, `%${query.search}%`),
        ilike(suppliers.email, `%${query.search}%`),
        ilike(suppliers.mobile, `%${query.search}%`),
        ilike(suppliers.gstNumber, `%${query.search}%`),
      )!,
    );
  }
  if (query.status) conditions.push(eq(suppliers.status, query.status));
  if (query.supplierTypeId) conditions.push(eq(suppliers.supplierTypeId, query.supplierTypeId));
  if (query.supplierCategoryId) conditions.push(eq(suppliers.supplierCategoryId, query.supplierCategoryId));
  return and(...conditions);
}

export async function listSuppliers(tenantId: string, query: SupplierListQuery) {
  const where = buildSupplierFilters(tenantId, query);
  const sortColumn = {
    supplierName: suppliers.supplierName,
    supplierCode: suppliers.supplierCode,
    createdAt: suppliers.createdAt,
    status: suppliers.status,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db.select().from(suppliers).where(where).orderBy(orderBy).limit(query.pageSize).offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(suppliers).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getSupplierById(tenantId: string, id: string) {
  const supplier = await db.query.suppliers.findFirst({
    where: and(eq(suppliers.id, id), eq(suppliers.tenantId, tenantId), notDeleted()),
  });
  if (!supplier) throw new NotFoundError('Supplier');
  return supplier;
}

export async function createSupplier(tenantId: string, input: CreateSupplierInput, createdBy: string) {
  await assertCodeAvailable(tenantId, input.supplierCode);

  if (!input.confirmDuplicate) {
    const duplicate = await findDuplicateSupplier(tenantId, input.supplierName, input.gstNumber || undefined);
    if (duplicate) {
      throw new ConflictError(
        `Possible duplicate: supplier "${duplicate.supplierName}" (${duplicate.supplierCode}) has a matching name or tax number`,
      );
    }
  }

  const { confirmDuplicate: _ignored, creditLimit, ...rest } = blankToUndefined(input);
  const [supplier] = await db
    .insert(suppliers)
    .values({
      ...rest,
      tenantId,
      creditLimit: creditLimit !== undefined ? creditLimit.toString() : undefined,
      createdBy,
    })
    .returning();

  if (!supplier) throw new Error('Failed to create supplier');
  return supplier;
}

export async function updateSupplier(tenantId: string, id: string, input: UpdateSupplierInput, updatedBy: string) {
  const existing = await getSupplierById(tenantId, id);
  if (input.supplierCode && input.supplierCode !== existing.supplierCode) {
    await assertCodeAvailable(tenantId, input.supplierCode, id);
  }

  const { creditLimit, ...rest } = blankToUndefined(input);
  const [updated] = await db
    .update(suppliers)
    .set({
      ...rest,
      creditLimit: creditLimit !== undefined ? creditLimit.toString() : undefined,
      updatedBy,
      updatedAt: new Date(),
    })
    .where(and(eq(suppliers.id, id), eq(suppliers.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

export async function deleteSupplier(tenantId: string, id: string, deletedBy: string) {
  const existing = await getSupplierById(tenantId, id);
  await db
    .update(suppliers)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(suppliers.id, id), eq(suppliers.tenantId, tenantId)));
  return existing;
}
