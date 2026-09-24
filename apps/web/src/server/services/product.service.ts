import { and, asc, count, desc, eq, ilike, isNull, ne, or } from 'drizzle-orm';
import type { CreateProductInput, ProductListQuery, UpdateProductInput } from '@pon/shared';
import { db, products } from '../db';
import { ConflictError, NotFoundError } from '@/lib/http';

function notDeleted() {
  return isNull(products.deletedAt);
}

/** Columns stored as Postgres `numeric`, which Drizzle expects as strings. */
const NUMERIC_FIELDS = [
  'conversionFactor',
  'minimumStock',
  'maximumStock',
  'reorderLevel',
  'reorderQuantity',
  'standardPurchasePrice',
  'standardSellingPrice',
  'costPrice',
] as const;

function normalise<T extends Record<string, unknown>>(input: T): Record<string, unknown> {
  const out: Record<string, unknown> = { ...input };
  for (const [key, value] of Object.entries(out)) {
    if (value === '') out[key] = undefined;
  }
  for (const field of NUMERIC_FIELDS) {
    const value = out[field];
    if (typeof value === 'number') out[field] = value.toString();
  }
  return out;
}

async function assertUnique(tenantId: string, productCode?: string, sku?: string, excludeId?: string) {
  if (productCode) {
    const conditions = [eq(products.tenantId, tenantId), eq(products.productCode, productCode), notDeleted()];
    if (excludeId) conditions.push(ne(products.id, excludeId));
    if (await db.query.products.findFirst({ where: and(...conditions) })) {
      throw new ConflictError(`Product code "${productCode}" is already in use`);
    }
  }
  if (sku) {
    const conditions = [eq(products.tenantId, tenantId), eq(products.sku, sku), notDeleted()];
    if (excludeId) conditions.push(ne(products.id, excludeId));
    if (await db.query.products.findFirst({ where: and(...conditions) })) {
      throw new ConflictError(`SKU "${sku}" is already in use`);
    }
  }
}

export function buildProductFilters(tenantId: string, query: Partial<ProductListQuery>) {
  const conditions = [eq(products.tenantId, tenantId), notDeleted()];
  if (query.search) {
    conditions.push(
      or(
        ilike(products.productName, `%${query.search}%`),
        ilike(products.productCode, `%${query.search}%`),
        ilike(products.sku, `%${query.search}%`),
        ilike(products.barcode, `%${query.search}%`),
        ilike(products.hsnSacCode, `%${query.search}%`),
        ilike(products.mpnNumber, `%${query.search}%`),
      )!,
    );
  }
  if (query.productCategoryId) conditions.push(eq(products.productCategoryId, query.productCategoryId));
  if (query.brandId) conditions.push(eq(products.brandId, query.brandId));
  if (query.productType) conditions.push(eq(products.productType, query.productType));
  if (query.isActive !== undefined) conditions.push(eq(products.isActive, query.isActive));
  if (query.crmOnly) conditions.push(eq(products.isCrmProduct, true));
  return and(...conditions);
}

export async function listProducts(tenantId: string, query: ProductListQuery) {
  const where = buildProductFilters(tenantId, query);
  const sortColumn = {
    productName: products.productName,
    productCode: products.productCode,
    sku: products.sku,
    createdAt: products.createdAt,
  }[query.sortBy];
  const orderBy = query.sortDir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const [items, totalRows] = await Promise.all([
    db.select().from(products).where(where).orderBy(orderBy).limit(query.pageSize).offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(products).where(where),
  ]);
  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getProductById(tenantId: string, id: string) {
  const product = await db.query.products.findFirst({
    where: and(eq(products.id, id), eq(products.tenantId, tenantId), notDeleted()),
  });
  if (!product) throw new NotFoundError('Product');
  return product;
}

export async function createProduct(tenantId: string, input: CreateProductInput, createdBy: string) {
  await assertUnique(tenantId, input.productCode, input.sku);

  const [product] = await db
    .insert(products)
    .values({ ...(normalise(input) as typeof products.$inferInsert), tenantId, createdBy })
    .returning();

  if (!product) throw new Error('Failed to create product');
  return product;
}

export async function updateProduct(tenantId: string, id: string, input: UpdateProductInput, updatedBy: string) {
  const existing = await getProductById(tenantId, id);
  await assertUnique(
    tenantId,
    input.productCode && input.productCode !== existing.productCode ? input.productCode : undefined,
    input.sku && input.sku !== existing.sku ? input.sku : undefined,
    id,
  );

  // The cross-field rules live outside the partial update schema (a PATCH may
  // send only one side of a pair), so they are re-checked against the merge.
  const merged = { ...existing, ...input };
  const minimumStock = Number(merged.minimumStock ?? 0);
  const maximumStock = merged.maximumStock === null || merged.maximumStock === undefined ? undefined : Number(merged.maximumStock);
  if (maximumStock !== undefined && maximumStock < minimumStock) {
    throw new ConflictError('Maximum stock must be greater than or equal to minimum stock');
  }
  if (merged.expiryEnabled && !merged.batchEnabled) {
    throw new ConflictError('Expiry tracking requires batch tracking to be enabled');
  }

  const [updated] = await db
    .update(products)
    .set({ ...(normalise(input) as Partial<typeof products.$inferInsert>), updatedBy, updatedAt: new Date() })
    .where(and(eq(products.id, id), eq(products.tenantId, tenantId)))
    .returning();

  return { before: existing, after: updated! };
}

export async function deleteProduct(tenantId: string, id: string, deletedBy: string) {
  const existing = await getProductById(tenantId, id);
  await db
    .update(products)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(products.id, id), eq(products.tenantId, tenantId)));
  return existing;
}
