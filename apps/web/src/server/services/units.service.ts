import { and, eq, isNull } from 'drizzle-orm';
import { db, products, uoms } from '../db';

/**
 * Every unit code and each product's stock / purchase / sales unit, so any
 * screen can print "250 Kg" next to a quantity. Display only: no quantity is
 * converted here.
 */
export async function unitsMap(tenantId: string) {
  const [units, prods] = await Promise.all([
    db.select({ id: uoms.id, code: uoms.code, name: uoms.name }).from(uoms).where(eq(uoms.tenantId, tenantId)),
    db
      .select({ id: products.id, uomId: products.uomId, purchaseUomId: products.purchaseUomId, salesUomId: products.salesUomId })
      .from(products)
      .where(and(eq(products.tenantId, tenantId), isNull(products.deletedAt))),
  ]);
  const code = new Map(units.map((u) => [u.id, u.code]));
  const unitOf = (id: string | null) => (id ? (code.get(id) ?? null) : null);
  return {
    uoms: Object.fromEntries(units.map((u) => [u.id, u.code])),
    /** For unit pickers: active and inactive alike, so an old line still shows its unit. */
    list: units.map((u) => ({ id: u.id, code: u.code, name: u.name })).sort((a, b) => a.code.localeCompare(b.code)),
    products: Object.fromEntries(
      prods.map((p) => {
        const stock = unitOf(p.uomId);
        return [
          p.id,
          {
            stock,
            purchase: unitOf(p.purchaseUomId) ?? stock,
            sales: unitOf(p.salesUomId) ?? stock,
            stockId: p.uomId,
            purchaseId: p.purchaseUomId ?? p.uomId,
            salesId: p.salesUomId ?? p.uomId,
          },
        ];
      }),
    ),
  };
}
