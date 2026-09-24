import { and, asc, count, desc, eq, ilike, isNull, or, type SQL } from 'drizzle-orm';
import type { CreateTermsSetInput, TermsSetKind, TermsSetListQuery, UpdateTermsSetInput } from '@pon/shared';
import { db, termsSets } from '../db';
import { ConflictError, NotFoundError, isUniqueViolation } from '@/lib/http';

export async function listTermsSets(tenantId: string, query: TermsSetListQuery) {
  const conditions: SQL[] = [eq(termsSets.tenantId, tenantId), isNull(termsSets.deletedAt)];
  if (query.kind) conditions.push(eq(termsSets.kind, query.kind));
  if (query.documentType) conditions.push(eq(termsSets.documentType, query.documentType));
  if (query.isActive !== undefined) conditions.push(eq(termsSets.isActive, query.isActive));
  if (query.search) {
    const term = `%${query.search}%`;
    conditions.push(or(ilike(termsSets.name, term), ilike(termsSets.description, term))!);
  }

  const where = and(...conditions);
  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(termsSets)
      .where(where)
      // The default first — it is the one applied automatically, so it is the
      // one a user checking "what will my next quotation say?" wants to see.
      .orderBy(desc(termsSets.isDefault), asc(termsSets.sortOrder), asc(termsSets.name))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(termsSets).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getTermsSetById(tenantId: string, id: string) {
  const [row] = await db
    .select()
    .from(termsSets)
    .where(and(eq(termsSets.id, id), eq(termsSets.tenantId, tenantId), isNull(termsSets.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Terms set');
  return row;
}

/**
 * The set applied automatically to a new document of this type, or null when
 * the tenant has not marked one. Callers copy its wording onto the document
 * rather than referencing it — see the note on `terms_sets`.
 */
export async function getDefaultTermsSet(tenantId: string, kind: TermsSetKind, documentType: string) {
  const [row] = await db
    .select()
    .from(termsSets)
    .where(
      and(
        eq(termsSets.tenantId, tenantId),
        eq(termsSets.kind, kind),
        eq(termsSets.documentType, documentType),
        eq(termsSets.isDefault, true),
        eq(termsSets.isActive, true),
        isNull(termsSets.deletedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function createTermsSet(tenantId: string, input: CreateTermsSetInput, createdBy: string) {
  try {
    return await db.transaction(async (tx) => {
      // Clear the incumbent default inside this transaction, or the partial
      // unique index rejects an otherwise valid save.
      if (input.isDefault) {
        await tx
          .update(termsSets)
          .set({ isDefault: false, updatedBy: createdBy, updatedAt: new Date() })
          .where(
            and(
              eq(termsSets.tenantId, tenantId),
              eq(termsSets.kind, input.kind),
              eq(termsSets.documentType, input.documentType),
              eq(termsSets.isDefault, true),
              isNull(termsSets.deletedAt),
            ),
          );
      }

      const [row] = await tx
        .insert(termsSets)
        .values({
          tenantId,
          kind: input.kind,
          documentType: input.documentType,
          name: input.name,
          description: input.description,
          clauses: input.clauses,
          terms: input.terms,
          isDefault: input.isDefault,
          isActive: input.isActive,
          sortOrder: input.sortOrder,
          createdBy,
        })
        .returning();
      if (!row) throw new Error('Failed to create terms set');
      return row;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`A ${input.kind.toLowerCase()} set named "${input.name}" already exists for this document type`);
    throw error;
  }
}

export async function updateTermsSet(tenantId: string, id: string, input: UpdateTermsSetInput, updatedBy: string) {
  const existing = await getTermsSetById(tenantId, id);

  try {
    return await db.transaction(async (tx) => {
      if (input.isDefault === true) {
        await tx
          .update(termsSets)
          .set({ isDefault: false, updatedBy, updatedAt: new Date() })
          .where(
            and(
              eq(termsSets.tenantId, tenantId),
              eq(termsSets.kind, existing.kind),
              eq(termsSets.documentType, existing.documentType),
              eq(termsSets.isDefault, true),
              isNull(termsSets.deletedAt),
            ),
          );
      }

      const [updated] = await tx
        .update(termsSets)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description || null } : {}),
          ...(input.clauses !== undefined ? { clauses: input.clauses } : {}),
          ...(input.terms !== undefined ? { terms: input.terms } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          updatedBy,
          updatedAt: new Date(),
        })
        .where(and(eq(termsSets.id, id), eq(termsSets.tenantId, tenantId)))
        .returning();
      return { before: existing, after: updated! };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`A set named "${input.name}" already exists for this document type`);
    throw error;
  }
}

export async function deleteTermsSet(tenantId: string, id: string, deletedBy: string) {
  const existing = await getTermsSetById(tenantId, id);
  await db
    .update(termsSets)
    .set({ deletedAt: new Date(), isDefault: false, updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(termsSets.id, id), eq(termsSets.tenantId, tenantId)));
  return existing;
}
