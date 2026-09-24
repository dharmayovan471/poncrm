import { and, asc, count, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import type {
  CreateCustomerSpecialPriceInput,
  CreatePriceListInput,
  CreatePriceListItemInput,
  CustomerSpecialPriceListQuery,
  PriceListItemListQuery,
  PriceListListQuery,
  SavePriceListItemsInput,
  UpdateCustomerSpecialPriceInput,
  UpdatePriceListInput,
  UpdatePriceListItemInput,
} from '@pon/shared';
import {
  currencies,
  customerSpecialPrices,
  customers,
  db,
  priceListItems,
  priceLists,
  products,
  uoms,
} from '../db';
import { ConflictError, NotFoundError, isUniqueViolation } from '@/lib/http';

/**
 * A cleared date input arrives as '' and must become NULL — an unbounded
 * window — rather than being written as an empty string or silently dropped,
 * which would leave a stale bound in place on update.
 */
const nullableDate = (v: string | undefined) => (v === undefined ? undefined : v === '' ? null : v);

/** Numeric columns take strings; going through Number first rejects `NaN` before it reaches Postgres. */
const money = (v: number) => v.toFixed(2);
const qty = (v: number) => v.toFixed(4);

async function assertProductBelongsToTenant(tenantId: string, productId: string) {
  const [row] = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.id, productId), eq(products.tenantId, tenantId), isNull(products.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Product');
}

async function assertCustomerBelongsToTenant(tenantId: string, customerId: string) {
  const [row] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.tenantId, tenantId), isNull(customers.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Customer');
}

// ---------------------------------------------------------------------------
// Price lists
// ---------------------------------------------------------------------------

const priceListSelect = {
  id: priceLists.id,
  code: priceLists.code,
  name: priceLists.name,
  description: priceLists.description,
  currencyId: priceLists.currencyId,
  currencyCode: currencies.code,
  validFrom: priceLists.validFrom,
  validTo: priceLists.validTo,
  isDefault: priceLists.isDefault,
  isActive: priceLists.isActive,
  createdAt: priceLists.createdAt,
  updatedAt: priceLists.updatedAt,
  /**
   * Counted in the list query so the grid can show how many products a list
   * prices and how many customers depend on it — the two facts that decide
   * whether a list is safe to deactivate, shown before the user tries.
   */
  itemCount: sql<number>`(
    select count(*)::int from price_list_items pli where pli.price_list_id = ${priceLists.id}
  )`,
  customerCount: sql<number>`(
    select count(*)::int from customers c
    where c.price_list_id = ${priceLists.id} and c.deleted_at is null
  )`,
};

export async function listPriceLists(tenantId: string, query: PriceListListQuery) {
  const conditions: SQL[] = [eq(priceLists.tenantId, tenantId), isNull(priceLists.deletedAt)];
  if (query.isActive !== undefined) conditions.push(eq(priceLists.isActive, query.isActive));
  if (query.search) {
    const term = `%${query.search}%`;
    conditions.push(or(ilike(priceLists.name, term), ilike(priceLists.code, term))!);
  }
  if (query.validOn) {
    conditions.push(
      and(
        or(isNull(priceLists.validFrom), sql`${priceLists.validFrom} <= ${query.validOn}`),
        or(isNull(priceLists.validTo), sql`${priceLists.validTo} >= ${query.validOn}`),
      )!,
    );
  }

  const where = and(...conditions);
  const [items, totalRows] = await Promise.all([
    db
      .select(priceListSelect)
      .from(priceLists)
      .leftJoin(currencies, eq(currencies.id, priceLists.currencyId))
      .where(where)
      // The default list first — it is the one that applies to everyone else,
      // so it is the row a user most often came to check.
      .orderBy(desc(priceLists.isDefault), asc(priceLists.name))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(priceLists).where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getPriceListById(tenantId: string, id: string) {
  const [row] = await db
    .select(priceListSelect)
    .from(priceLists)
    .leftJoin(currencies, eq(currencies.id, priceLists.currencyId))
    .where(and(eq(priceLists.id, id), eq(priceLists.tenantId, tenantId), isNull(priceLists.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Price list');
  return row;
}

/**
 * Creates a list, and — when it is to be the default — demotes the incumbent
 * in the same transaction. The partial unique index on `(tenant_id) where
 * is_default` is the real guarantee; doing the demotion inside the transaction
 * is what stops that index from rejecting an otherwise valid save.
 */
export async function createPriceList(tenantId: string, input: CreatePriceListInput, createdBy: string) {
  try {
    return await db.transaction(async (tx) => {
      if (input.isDefault) {
        await tx
          .update(priceLists)
          .set({ isDefault: false, updatedBy: createdBy, updatedAt: new Date() })
          .where(and(eq(priceLists.tenantId, tenantId), eq(priceLists.isDefault, true), isNull(priceLists.deletedAt)));
      }

      const [row] = await tx
        .insert(priceLists)
        .values({
          tenantId,
          code: input.code,
          name: input.name,
          description: input.description || undefined,
          currencyId: input.currencyId || undefined,
          validFrom: nullableDate(input.validFrom) ?? undefined,
          validTo: nullableDate(input.validTo) ?? undefined,
          isDefault: input.isDefault,
          isActive: input.isActive,
          createdBy,
        })
        .returning();
      if (!row) throw new Error('Failed to create price list');
      return row;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`Price list code "${input.code}" is already in use`);
    throw error;
  }
}

export async function updatePriceList(tenantId: string, id: string, input: UpdatePriceListInput, updatedBy: string) {
  const existing = await getPriceListById(tenantId, id);

  try {
    return await db.transaction(async (tx) => {
      if (input.isDefault === true) {
        await tx
          .update(priceLists)
          .set({ isDefault: false, updatedBy, updatedAt: new Date() })
          .where(
            and(
              eq(priceLists.tenantId, tenantId),
              eq(priceLists.isDefault, true),
              isNull(priceLists.deletedAt),
              sql`${priceLists.id} <> ${id}`,
            ),
          );
      }

      const [updated] = await tx
        .update(priceLists)
        .set({
          ...(input.code !== undefined ? { code: input.code } : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description || null } : {}),
          ...(input.currencyId !== undefined ? { currencyId: input.currencyId || null } : {}),
          ...(input.validFrom !== undefined ? { validFrom: nullableDate(input.validFrom) } : {}),
          ...(input.validTo !== undefined ? { validTo: nullableDate(input.validTo) } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedBy,
          updatedAt: new Date(),
        })
        .where(and(eq(priceLists.id, id), eq(priceLists.tenantId, tenantId)))
        .returning();
      return { before: existing, after: updated! };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(`Price list code "${input.code}" is already in use`);
    throw error;
  }
}

/**
 * Soft-deletes a list, but refuses while customers are still assigned to it.
 *
 * Deleting it out from under them would not error — `resolvePrice` skips
 * deleted lists — it would silently move those customers onto standard
 * pricing, which is a price change nobody authorised. Better to make the
 * reassignment explicit.
 */
export async function deletePriceList(tenantId: string, id: string, deletedBy: string) {
  const existing = await getPriceListById(tenantId, id);

  const [assigned] = await db
    .select({ total: count() })
    .from(customers)
    .where(and(eq(customers.tenantId, tenantId), eq(customers.priceListId, id), isNull(customers.deletedAt)));
  if ((assigned?.total ?? 0) > 0) {
    throw new ConflictError(
      `${assigned!.total} customer(s) are on this price list — move them to another list before deleting it`,
    );
  }

  await db
    .update(priceLists)
    .set({ deletedAt: new Date(), isDefault: false, updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(priceLists.id, id), eq(priceLists.tenantId, tenantId)));

  return existing;
}

// ---------------------------------------------------------------------------
// Price list items
// ---------------------------------------------------------------------------

const priceListItemSelect = {
  id: priceListItems.id,
  priceListId: priceListItems.priceListId,
  productId: priceListItems.productId,
  productCode: products.productCode,
  productName: products.productName,
  mpnNumber: products.mpnNumber,
  /** The rate is per selling unit, so the sales UOM is the one to show — falling back to the stocking UOM where a product has no separate sales unit. */
  uomCode: uoms.code,
  standardSellingPrice: products.standardSellingPrice,
  unitPrice: priceListItems.unitPrice,
  minQuantity: priceListItems.minQuantity,
  discountPercent: priceListItems.discountPercent,
  updatedAt: priceListItems.updatedAt,
};

export async function listPriceListItems(tenantId: string, priceListId: string, query: PriceListItemListQuery) {
  await getPriceListById(tenantId, priceListId);

  const conditions: SQL[] = [eq(priceListItems.tenantId, tenantId), eq(priceListItems.priceListId, priceListId)];
  if (query.search) {
    const term = `%${query.search}%`;
    conditions.push(
      or(
        ilike(products.productName, term),
        ilike(products.productCode, term),
        ilike(products.mpnNumber, term),
        ilike(products.sku, term),
      )!,
    );
  }

  const where = and(...conditions);
  const [items, totalRows] = await Promise.all([
    db
      .select(priceListItemSelect)
      .from(priceListItems)
      .innerJoin(products, eq(products.id, priceListItems.productId))
      .leftJoin(uoms, sql`${uoms.id} = coalesce(${products.salesUomId}, ${products.uomId})`)
      .where(where)
      // Product, then slab ascending — a product's slabs read as a ladder.
      .orderBy(asc(products.productName), asc(priceListItems.minQuantity))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(priceListItems)
      .innerJoin(products, eq(products.id, priceListItems.productId))
      .where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function addPriceListItem(tenantId: string, priceListId: string, input: CreatePriceListItemInput, createdBy: string) {
  await getPriceListById(tenantId, priceListId);
  await assertProductBelongsToTenant(tenantId, input.productId);

  try {
    const [row] = await db
      .insert(priceListItems)
      .values({
        tenantId,
        priceListId,
        productId: input.productId,
        unitPrice: money(input.unitPrice),
        minQuantity: qty(input.minQuantity),
        discountPercent: input.discountPercent.toFixed(2),
        createdBy,
      })
      .returning();
    if (!row) throw new Error('Failed to add price');
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError('This product already has a price at that minimum quantity on this list');
    }
    throw error;
  }
}

export async function updatePriceListItem(
  tenantId: string,
  priceListId: string,
  itemId: string,
  input: UpdatePriceListItemInput,
  updatedBy: string,
) {
  await getPriceListById(tenantId, priceListId);

  const [existing] = await db
    .select()
    .from(priceListItems)
    .where(and(eq(priceListItems.id, itemId), eq(priceListItems.tenantId, tenantId), eq(priceListItems.priceListId, priceListId)))
    .limit(1);
  if (!existing) throw new NotFoundError('Price');

  if (input.productId) await assertProductBelongsToTenant(tenantId, input.productId);

  try {
    const [updated] = await db
      .update(priceListItems)
      .set({
        ...(input.productId !== undefined ? { productId: input.productId } : {}),
        ...(input.unitPrice !== undefined ? { unitPrice: money(input.unitPrice) } : {}),
        ...(input.minQuantity !== undefined ? { minQuantity: qty(input.minQuantity) } : {}),
        ...(input.discountPercent !== undefined ? { discountPercent: input.discountPercent.toFixed(2) } : {}),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(priceListItems.id, itemId), eq(priceListItems.tenantId, tenantId)))
      .returning();
    return { before: existing, after: updated! };
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError('This product already has a price at that minimum quantity on this list');
    }
    throw error;
  }
}

export async function deletePriceListItem(tenantId: string, priceListId: string, itemId: string) {
  await getPriceListById(tenantId, priceListId);

  const [existing] = await db
    .select()
    .from(priceListItems)
    .where(and(eq(priceListItems.id, itemId), eq(priceListItems.tenantId, tenantId), eq(priceListItems.priceListId, priceListId)))
    .limit(1);
  if (!existing) throw new NotFoundError('Price');

  // Hard delete: a price list item carries no history of its own, and the
  // table's unique index deliberately has no `deleted_at` predicate — a
  // soft-deleted row would keep blocking its own slab from being re-added.
  await db.delete(priceListItems).where(and(eq(priceListItems.id, itemId), eq(priceListItems.tenantId, tenantId)));
  return existing;
}

/**
 * Replaces a list's rates wholesale, in one transaction.
 *
 * The grid edits many rows at once; sending them as one document means a
 * rejected row (a duplicate slab, an unknown product) leaves the list exactly
 * as it was, instead of half-applied with no record of where it stopped.
 */
export async function savePriceListItems(
  tenantId: string,
  priceListId: string,
  input: SavePriceListItemsInput,
  savedBy: string,
) {
  await getPriceListById(tenantId, priceListId);

  const seen = new Set<string>();
  for (const item of input.items) {
    const key = `${item.productId}@${qty(item.minQuantity)}`;
    if (seen.has(key)) {
      throw new ConflictError('The same product appears twice at the same minimum quantity — each slab must be unique');
    }
    seen.add(key);
  }

  const productIds = [...new Set(input.items.map((i) => i.productId))];
  if (productIds.length) {
    const owned = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.tenantId, tenantId), isNull(products.deletedAt), sql`${products.id} = any(${productIds})`));
    if (owned.length !== productIds.length) throw new NotFoundError('Product');
  }

  return await db.transaction(async (tx) => {
    await tx.delete(priceListItems).where(and(eq(priceListItems.tenantId, tenantId), eq(priceListItems.priceListId, priceListId)));

    if (!input.items.length) return { saved: 0 };

    await tx.insert(priceListItems).values(
      input.items.map((item) => ({
        tenantId,
        priceListId,
        productId: item.productId,
        unitPrice: money(item.unitPrice),
        minQuantity: qty(item.minQuantity),
        discountPercent: item.discountPercent.toFixed(2),
        createdBy: savedBy,
        updatedBy: savedBy,
      })),
    );

    return { saved: input.items.length };
  });
}

// ---------------------------------------------------------------------------
// Customer special prices
// ---------------------------------------------------------------------------

const specialPriceSelect = {
  id: customerSpecialPrices.id,
  customerId: customerSpecialPrices.customerId,
  customerName: customers.customerName,
  customerCode: customers.customerCode,
  productId: customerSpecialPrices.productId,
  productCode: products.productCode,
  productName: products.productName,
  mpnNumber: products.mpnNumber,
  standardSellingPrice: products.standardSellingPrice,
  unitPrice: customerSpecialPrices.unitPrice,
  minQuantity: customerSpecialPrices.minQuantity,
  validFrom: customerSpecialPrices.validFrom,
  validTo: customerSpecialPrices.validTo,
  reference: customerSpecialPrices.reference,
  isActive: customerSpecialPrices.isActive,
  createdAt: customerSpecialPrices.createdAt,
  updatedAt: customerSpecialPrices.updatedAt,
};

export async function listCustomerSpecialPrices(tenantId: string, query: CustomerSpecialPriceListQuery) {
  const conditions: SQL[] = [eq(customerSpecialPrices.tenantId, tenantId), isNull(customerSpecialPrices.deletedAt)];
  if (query.customerId) conditions.push(eq(customerSpecialPrices.customerId, query.customerId));
  if (query.productId) conditions.push(eq(customerSpecialPrices.productId, query.productId));
  if (query.isActive !== undefined) conditions.push(eq(customerSpecialPrices.isActive, query.isActive));
  if (query.search) {
    const term = `%${query.search}%`;
    conditions.push(
      or(
        ilike(customers.customerName, term),
        ilike(products.productName, term),
        ilike(products.productCode, term),
        ilike(products.mpnNumber, term),
        ilike(customerSpecialPrices.reference, term),
      )!,
    );
  }

  const where = and(...conditions);
  const base = () =>
    db
      .select(specialPriceSelect)
      .from(customerSpecialPrices)
      .innerJoin(customers, eq(customers.id, customerSpecialPrices.customerId))
      .innerJoin(products, eq(products.id, customerSpecialPrices.productId));

  const [items, totalRows] = await Promise.all([
    base()
      .where(where)
      .orderBy(asc(customers.customerName), asc(products.productName), asc(customerSpecialPrices.minQuantity))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db
      .select({ total: count() })
      .from(customerSpecialPrices)
      .innerJoin(customers, eq(customers.id, customerSpecialPrices.customerId))
      .innerJoin(products, eq(products.id, customerSpecialPrices.productId))
      .where(where),
  ]);

  const total = totalRows[0]?.total ?? 0;
  return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function getCustomerSpecialPriceById(tenantId: string, id: string) {
  const [row] = await db
    .select(specialPriceSelect)
    .from(customerSpecialPrices)
    .innerJoin(customers, eq(customers.id, customerSpecialPrices.customerId))
    .innerJoin(products, eq(products.id, customerSpecialPrices.productId))
    .where(and(eq(customerSpecialPrices.id, id), eq(customerSpecialPrices.tenantId, tenantId), isNull(customerSpecialPrices.deletedAt)))
    .limit(1);
  if (!row) throw new NotFoundError('Customer price');
  return row;
}

export async function createCustomerSpecialPrice(tenantId: string, input: CreateCustomerSpecialPriceInput, createdBy: string) {
  await assertCustomerBelongsToTenant(tenantId, input.customerId);
  await assertProductBelongsToTenant(tenantId, input.productId);

  try {
    const [row] = await db
      .insert(customerSpecialPrices)
      .values({
        tenantId,
        customerId: input.customerId,
        productId: input.productId,
        unitPrice: money(input.unitPrice),
        minQuantity: qty(input.minQuantity),
        validFrom: nullableDate(input.validFrom) ?? undefined,
        validTo: nullableDate(input.validTo) ?? undefined,
        reference: input.reference || undefined,
        isActive: input.isActive,
        createdBy,
      })
      .returning();
    if (!row) throw new Error('Failed to create customer price');
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError('This customer already has a price for that product at that minimum quantity');
    }
    throw error;
  }
}

export async function updateCustomerSpecialPrice(
  tenantId: string,
  id: string,
  input: UpdateCustomerSpecialPriceInput,
  updatedBy: string,
) {
  const existing = await getCustomerSpecialPriceById(tenantId, id);

  try {
    const [updated] = await db
      .update(customerSpecialPrices)
      .set({
        ...(input.unitPrice !== undefined ? { unitPrice: money(input.unitPrice) } : {}),
        ...(input.minQuantity !== undefined ? { minQuantity: qty(input.minQuantity) } : {}),
        ...(input.validFrom !== undefined ? { validFrom: nullableDate(input.validFrom) } : {}),
        ...(input.validTo !== undefined ? { validTo: nullableDate(input.validTo) } : {}),
        ...(input.reference !== undefined ? { reference: input.reference || null } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedBy,
        updatedAt: new Date(),
      })
      .where(and(eq(customerSpecialPrices.id, id), eq(customerSpecialPrices.tenantId, tenantId)))
      .returning();
    return { before: existing, after: updated! };
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError('This customer already has a price for that product at that minimum quantity');
    }
    throw error;
  }
}

export async function deleteCustomerSpecialPrice(tenantId: string, id: string, deletedBy: string) {
  const existing = await getCustomerSpecialPriceById(tenantId, id);

  await db
    .update(customerSpecialPrices)
    .set({ deletedAt: new Date(), updatedBy: deletedBy, updatedAt: new Date() })
    .where(and(eq(customerSpecialPrices.id, id), eq(customerSpecialPrices.tenantId, tenantId)));

  return existing;
}
