import { and, asc, count, desc, eq, ilike, isNull } from 'drizzle-orm';
import type { CreateProductQuestionTemplateInput, ProductQuestionTemplateListQuery, UpdateProductQuestionTemplateInput } from '@pon/shared';
import { db, productQuestionTemplates, productQuestions, productTypes, products } from '../db';
import { ConflictError, NotFoundError, isUniqueViolation } from '@/lib/http';

function notDeleted() {
  return isNull(productQuestionTemplates.deletedAt);
}

async function assertProductTypeBelongsToTenant(tenantId: string, productTypeId: string) {
  const row = await db.query.productTypes.findFirst({
    where: and(eq(productTypes.id, productTypeId), eq(productTypes.tenantId, tenantId), isNull(productTypes.deletedAt)),
  });
  if (!row) throw new NotFoundError('Product type');
}

async function assertProductBelongsToTenant(tenantId: string, productId: string) {
  const row = await db.query.products.findFirst({ where: and(eq(products.id, productId), eq(products.tenantId, tenantId), isNull(products.deletedAt)) });
  if (!row) throw new NotFoundError('Product');
}

const CONFLICT_MESSAGE = 'There is already an active question template for that product type / product';

export async function listProductQuestionTemplates(tenantId: string, query: ProductQuestionTemplateListQuery) {
  const conditions = [eq(productQuestionTemplates.tenantId, tenantId), notDeleted()];
  if (query.productTypeId) conditions.push(eq(productQuestionTemplates.productTypeId, query.productTypeId));
  if (query.productId) conditions.push(eq(productQuestionTemplates.productId, query.productId));
  if (query.appliesTo === 'PRODUCT_TYPE') conditions.push(isNull(productQuestionTemplates.productId));
  if (query.appliesTo === 'PRODUCT') conditions.push(isNull(productQuestionTemplates.productTypeId));
  if (typeof query.isActive === 'boolean') conditions.push(eq(productQuestionTemplates.isActive, query.isActive));
  if (query.search) conditions.push(ilike(productQuestionTemplates.templateName, `%${query.search}%`));

  const where = and(...conditions);
  const sortColumn = query.sortBy === 'templateName' ? productQuestionTemplates.templateName : productQuestionTemplates.createdAt;
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db
      .select({
        template: productQuestionTemplates,
        productTypeName: productTypes.name,
        productName: products.productName,
        productCode: products.productCode,
        questionCount: count(productQuestions.id),
      })
      .from(productQuestionTemplates)
      .leftJoin(productTypes, eq(productTypes.id, productQuestionTemplates.productTypeId))
      .leftJoin(products, eq(products.id, productQuestionTemplates.productId))
      .leftJoin(productQuestions, and(eq(productQuestions.templateId, productQuestionTemplates.id), isNull(productQuestions.deletedAt)))
      .where(where)
      .groupBy(productQuestionTemplates.id, productTypes.name, products.productName, products.productCode)
      .orderBy(orderBy)
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(productQuestionTemplates).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;

  return {
    items: items.map((row) => ({ ...row.template, productTypeName: row.productTypeName, productName: row.productName, productCode: row.productCode, questionCount: row.questionCount })),
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function getProductQuestionTemplateById(tenantId: string, id: string) {
  const row = await db
    .select({
      template: productQuestionTemplates,
      productTypeName: productTypes.name,
      productName: products.productName,
      productCode: products.productCode,
    })
    .from(productQuestionTemplates)
    .leftJoin(productTypes, eq(productTypes.id, productQuestionTemplates.productTypeId))
    .leftJoin(products, eq(products.id, productQuestionTemplates.productId))
    .where(and(eq(productQuestionTemplates.id, id), eq(productQuestionTemplates.tenantId, tenantId), notDeleted()))
    .limit(1);
  const found = row[0];
  if (!found) throw new NotFoundError('Question template');
  return { ...found.template, productTypeName: found.productTypeName, productName: found.productName, productCode: found.productCode };
}

/** The active template for a Product Type, or `undefined` — at most one exists by construction. */
export async function activeTemplateForProductType(tenantId: string, productTypeId: string) {
  return db.query.productQuestionTemplates.findFirst({
    where: and(eq(productQuestionTemplates.tenantId, tenantId), eq(productQuestionTemplates.productTypeId, productTypeId), eq(productQuestionTemplates.isActive, true), notDeleted()),
  });
}

/** The active template for a Product, or `undefined` — at most one exists by construction. */
export async function activeTemplateForProduct(tenantId: string, productId: string) {
  return db.query.productQuestionTemplates.findFirst({
    where: and(eq(productQuestionTemplates.tenantId, tenantId), eq(productQuestionTemplates.productId, productId), eq(productQuestionTemplates.isActive, true), notDeleted()),
  });
}

export async function createProductQuestionTemplate(tenantId: string, input: CreateProductQuestionTemplateInput, createdBy: string) {
  if (input.productTypeId) await assertProductTypeBelongsToTenant(tenantId, input.productTypeId);
  if (input.productId) await assertProductBelongsToTenant(tenantId, input.productId);

  try {
    const [row] = await db
      .insert(productQuestionTemplates)
      .values({
        tenantId,
        productTypeId: input.productTypeId,
        productId: input.productId,
        templateName: input.templateName,
        description: input.description,
        isActive: input.isActive,
        createdBy,
      })
      .returning();
    if (!row) throw new ConflictError('Failed to create the question template');
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(CONFLICT_MESSAGE);
    throw error;
  }
}

export async function updateProductQuestionTemplate(tenantId: string, id: string, input: UpdateProductQuestionTemplateInput, updatedBy: string) {
  const existing = await getProductQuestionTemplateById(tenantId, id);
  try {
    const [row] = await db
      .update(productQuestionTemplates)
      .set({ ...input, updatedBy, updatedAt: new Date() })
      .where(and(eq(productQuestionTemplates.id, id), eq(productQuestionTemplates.tenantId, tenantId)))
      .returning();
    return { before: existing, after: row! };
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(CONFLICT_MESSAGE);
    throw error;
  }
}

/** Soft delete — does not touch the template's questions, which stay active on their parent regardless. */
export async function deleteProductQuestionTemplate(tenantId: string, id: string, updatedBy: string) {
  const existing = await getProductQuestionTemplateById(tenantId, id);
  await db
    .update(productQuestionTemplates)
    .set({ deletedAt: new Date(), updatedBy, updatedAt: new Date() })
    .where(and(eq(productQuestionTemplates.id, id), eq(productQuestionTemplates.tenantId, tenantId)));
  return existing;
}

/**
 * Get-or-create the single active product-level template — the transparent
 * backing store behind Purchase's inline "Essential Questions" UI, which has
 * no template concept of its own. Race-safe: a concurrent double-insert hits
 * the one-active-template-per-product partial-unique index and raises 23505,
 * which we catch and resolve by re-reading the row the other request won.
 */
export async function ensureDefaultProductTemplate(tenantId: string, productId: string, actorId: string) {
  await assertProductBelongsToTenant(tenantId, productId);

  const existing = await activeTemplateForProduct(tenantId, productId);
  if (existing) return existing;

  const product = await db.query.products.findFirst({ where: and(eq(products.id, productId), eq(products.tenantId, tenantId)) });
  if (!product) throw new NotFoundError('Product');

  try {
    const [row] = await db
      .insert(productQuestionTemplates)
      .values({ tenantId, productId, templateName: `${product.productName} Questions`, isActive: true, createdBy: actorId })
      .returning();
    if (!row) throw new ConflictError('Failed to create the default question template');
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      const winner = await activeTemplateForProduct(tenantId, productId);
      if (winner) return winner;
    }
    throw error;
  }
}
