import { and, desc, eq, isNull, lte, or, sql, type AnyColumn } from 'drizzle-orm';
import {
  customerSpecialPrices,
  customers,
  db,
  priceListItems,
  priceLists,
  products,
} from '../db';

/** Where a resolved price came from — surfaced to the UI so a rate is never unexplained. */
export type PriceSource = 'CUSTOMER_SPECIAL' | 'PRICE_LIST' | 'STANDARD' | 'NONE';

export interface ResolvedPrice {
  productId: string;
  unitPrice: number;
  source: PriceSource;
  /** Human-readable provenance, e.g. 'Price list: Distributor Tier 1'. */
  sourceLabel: string;
  /** The list/agreement the price came from, when it came from one. */
  sourceId?: string;
  /** Set when the source carried a discount, so the caller can show list-vs-net. */
  listPrice?: number;
  discountPercent?: number;
}

export interface PriceRequest {
  customerId?: string;
  productId: string;
  quantity?: number;
  /** The date the price must be valid on; defaults to today. */
  onDate?: string;
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * A date window that either has no bound or contains `onDate`. Typed on
 * `AnyColumn` so the one helper serves both the price list and the
 * customer-specific tables rather than being duplicated per table.
 */
function validOn(fromCol: AnyColumn, toCol: AnyColumn, onDate: string) {
  return and(
    or(isNull(fromCol), sql`${fromCol} <= ${onDate}`),
    or(isNull(toCol), sql`${toCol} >= ${onDate}`),
  )!;
}

/**
 * Resolves the price for one product, for one customer, at one quantity.
 *
 * Precedence, highest first:
 *   1. Customer Special Price — a rate agreed with this customer for this
 *      product. Dated, so a negotiated or contract price expires by itself.
 *   2. Price List — the customer's assigned list, else the tenant default.
 *      Only lists valid on the date apply.
 *   3. Standard Selling Price on the product.
 *
 * Within tiers 1 and 2, quantity slabs apply: the row with the highest
 * `minQuantity` at or below the ordered quantity wins, so ordering more can
 * only ever move you to a better (or equal) slab, never a worse one.
 *
 * A product with no price anywhere resolves to 0 with source NONE rather than
 * silently reporting 0 as if it were a real price — the caller can then say so.
 */
export async function resolvePrice(tenantId: string, request: PriceRequest): Promise<ResolvedPrice> {
  const onDate = request.onDate ?? new Date().toISOString().slice(0, 10);
  const quantity = request.quantity ?? 1;

  // ---- 1. Customer special price -------------------------------------
  if (request.customerId) {
    const [special] = await db
      .select()
      .from(customerSpecialPrices)
      .where(
        and(
          eq(customerSpecialPrices.tenantId, tenantId),
          eq(customerSpecialPrices.customerId, request.customerId),
          eq(customerSpecialPrices.productId, request.productId),
          eq(customerSpecialPrices.isActive, true),
          isNull(customerSpecialPrices.deletedAt),
          lte(customerSpecialPrices.minQuantity, quantity.toString()),
          validOn(customerSpecialPrices.validFrom, customerSpecialPrices.validTo, onDate),
        ),
      )
      .orderBy(desc(customerSpecialPrices.minQuantity))
      .limit(1);

    if (special) {
      return {
        productId: request.productId,
        unitPrice: round2(num(special.unitPrice)),
        source: 'CUSTOMER_SPECIAL',
        sourceLabel: special.reference ? `Customer price (${special.reference})` : 'Customer-specific price',
        sourceId: special.id,
      };
    }
  }

  // ---- 2. Price list --------------------------------------------------
  // The customer's own list if they have one, otherwise the tenant default.
  let listId: string | null = null;
  if (request.customerId) {
    const [customer] = await db
      .select({ priceListId: customers.priceListId })
      .from(customers)
      .where(and(eq(customers.id, request.customerId), eq(customers.tenantId, tenantId)))
      .limit(1);
    listId = customer?.priceListId ?? null;
  }

  const listConditions = [
    eq(priceLists.tenantId, tenantId),
    eq(priceLists.isActive, true),
    isNull(priceLists.deletedAt),
    validOn(priceLists.validFrom, priceLists.validTo, onDate),
  ];
  const [list] = await db
    .select()
    .from(priceLists)
    .where(and(...listConditions, listId ? eq(priceLists.id, listId) : eq(priceLists.isDefault, true)))
    .limit(1);

  if (list) {
    const [item] = await db
      .select()
      .from(priceListItems)
      .where(
        and(
          eq(priceListItems.tenantId, tenantId),
          eq(priceListItems.priceListId, list.id),
          eq(priceListItems.productId, request.productId),
          lte(priceListItems.minQuantity, quantity.toString()),
        ),
      )
      .orderBy(desc(priceListItems.minQuantity))
      .limit(1);

    if (item) {
      const listPrice = num(item.unitPrice);
      const discountPercent = num(item.discountPercent);
      return {
        productId: request.productId,
        unitPrice: round2(listPrice - (listPrice * discountPercent) / 100),
        source: 'PRICE_LIST',
        sourceLabel: `Price list: ${list.name}`,
        sourceId: list.id,
        listPrice: round2(listPrice),
        discountPercent,
      };
    }
  }

  // ---- 3. Standard selling price --------------------------------------
  const [product] = await db
    .select({ standardSellingPrice: products.standardSellingPrice })
    .from(products)
    .where(and(eq(products.id, request.productId), eq(products.tenantId, tenantId)))
    .limit(1);

  if (!product) {
    return { productId: request.productId, unitPrice: 0, source: 'NONE', sourceLabel: 'Product not found' };
  }

  const standard = num(product.standardSellingPrice);
  return {
    productId: request.productId,
    unitPrice: round2(standard),
    source: standard > 0 ? 'STANDARD' : 'NONE',
    sourceLabel: standard > 0 ? 'Standard selling price' : 'No price set for this product',
  };
}

/** Resolves several lines in one call — what a document form needs when the customer changes. */
export async function resolvePrices(
  tenantId: string,
  customerId: string | undefined,
  lines: Array<{ productId: string; quantity?: number }>,
  onDate?: string,
): Promise<ResolvedPrice[]> {
  return Promise.all(lines.map((line) => resolvePrice(tenantId, { ...line, customerId, onDate })));
}
