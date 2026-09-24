const round = (value: number) => Math.round(value * 100) / 100;

export interface SalesLineInput {
  quantity: number;
  unitRate: number;
  discountPercent?: number;
  taxPercent?: number;
}

export interface SalesComputedLine {
  gross: number;
  discountAmount: number;
  taxable: number;
  taxAmount: number;
  lineTotal: number;
}

export interface SalesComputedTotals {
  lines: SalesComputedLine[];
  subtotal: number;
  /**
   * Sum of the lines' pre-tax values. `subtotal` above is tax-inclusive
   * (lineTotal already contains its own tax), so anything quoted as a
   * percentage "of the goods" — freight, most commonly — must be worked out
   * against this figure instead, or it silently inflates by the tax rate.
   */
  taxableSubtotal: number;
  orderDiscountAmount: number;
  taxAmount: number;
  shippingCharge: number;
  otherCharges: number;
  /** Tax charged on the freight itself, when freight is taxed at its own rate. 0 unless `freightTaxPercent` was supplied. */
  freightTaxAmount: number;
  roundOff: number;
  grandTotal: number;
}

/**
 * Shared by quotation.service.ts and sale-order.service.ts — both documents
 * price identically. Per-line: gross → line discount% → taxable → line tax%
 * → line total, exactly like recalculatePurchaseOrderTotals(). Then, unlike
 * Purchase, an order-level discount comes off the summed subtotal (spec's
 * explicit "Order Discount" step) — applied post-tax rather than
 * re-apportioned across lines' tax, which would double up the tax math for
 * no real benefit. Client-submitted totals are never read; the caller
 * discards them and persists only what this function returns.
 */
export function recalculateSalesTotals(
  items: SalesLineInput[],
  orderDiscountPercent = 0,
  shippingCharge = 0,
  otherCharges = 0,
  /**
   * Freight is routinely taxed at a different rate from the goods it carries
   * (5% on the goods, 18% on the freight, on a real order we reconciled
   * against). Defaulting to 0 leaves every existing caller's grand total
   * byte-for-byte unchanged.
   */
  freightTaxPercent = 0,
  /**
   * An exact order-discount amount, used in place of the percent-derived one.
   *
   * A percent is capped at 2dp by its column, so a negotiated price agreed to
   * the rupee can land a rupee or two away once the percent is rounded — and a
   * quotation that disagrees with the customer's own PO by ₹1 is a real
   * problem, not a rounding curiosity. Negotiation acceptance passes the exact
   * figure here; everything else leaves it undefined and keeps the percent.
   */
  orderDiscountAmountOverride?: number,
): SalesComputedTotals {
  const lines: SalesComputedLine[] = items.map((item) => {
    const gross = round(item.quantity * item.unitRate);
    const discountAmount = round((gross * (item.discountPercent ?? 0)) / 100);
    const taxable = round(gross - discountAmount);
    const taxAmount = round((taxable * (item.taxPercent ?? 0)) / 100);
    return { gross, discountAmount, taxable, taxAmount, lineTotal: round(taxable + taxAmount) };
  });

  const subtotal = round(lines.reduce((acc, line) => acc + line.lineTotal, 0));
  const taxableSubtotal = round(lines.reduce((acc, line) => acc + line.taxable, 0));
  const orderDiscountAmount = orderDiscountAmountOverride === undefined ? round((subtotal * orderDiscountPercent) / 100) : round(orderDiscountAmountOverride);
  const taxAmount = round(lines.reduce((acc, line) => acc + line.taxAmount, 0));
  const shipping = round(shippingCharge);
  const other = round(otherCharges);

  const freightTaxAmount = round((shipping * freightTaxPercent) / 100);

  const beforeRounding = round(subtotal - orderDiscountAmount + shipping + other + freightTaxAmount);
  const grandTotal = Math.round(beforeRounding);
  const roundOff = round(grandTotal - beforeRounding);

  return { lines, subtotal, taxableSubtotal, orderDiscountAmount, taxAmount, shippingCharge: shipping, otherCharges: other, freightTaxAmount, roundOff, grandTotal };
}

/**
 * The order-discount percent that makes `recalculateSalesTotals` land on
 * `targetGrandTotal` for these lines — what a negotiation's single accepted
 * price becomes at the line-item level, without touching quantities, rates,
 * or per-line discounts (a negotiation moves the overall commercial figure;
 * a revision is the tool for changing scope).
 *
 * Solvable in closed form rather than by search: the order discount is
 * applied post-tax against the (tax-independent) subtotal, so grandTotal is
 * exactly linear in orderDiscountPercent — see the formula this inverts,
 * `grandTotal = subtotal - subtotal*pct/100 + shipping + other`.
 *
 * The result is clamped to [0, 100] and rounded to 2dp to fit the column's
 * scale, so the actual achieved total can differ from the target by a small
 * rounding remainder — callers should recompute and show the real total
 * rather than assume it lands exactly, and reject the negotiation's own
 * request if a discount of 100%+ would be needed (the price cannot be
 * reached by discount alone).
 */
/**
 * The exact order-discount AMOUNT that lands the grand total on
 * `targetGrandTotal`. Preferred over the percent solver wherever the target is
 * a figure someone agreed to the rupee — it has no 2dp rounding error, so the
 * document matches the price that was actually negotiated.
 *
 * Returns null when the target cannot be reached by discounting alone (it is
 * above the undiscounted total, or would need a discount past 100%).
 */
export function solveOrderDiscountAmountForTarget(
  items: SalesLineInput[],
  shippingCharge: number,
  otherCharges: number,
  freightTaxPercent: number,
  targetGrandTotal: number,
): number | null {
  const base = recalculateSalesTotals(items, 0, shippingCharge, otherCharges, freightTaxPercent);
  // `grandTotal` is the rounded figure; the discount has to close the gap to
  // the unrounded one, or the final Math.round can still drift by a rupee.
  const beforeRounding = base.subtotal + base.shippingCharge + base.otherCharges + base.freightTaxAmount;
  const discount = round(beforeRounding - targetGrandTotal);
  if (discount < 0 || discount > base.subtotal) return null;
  return discount;
}

export function solveOrderDiscountPercentForTarget(
  items: SalesLineInput[],
  shippingCharge: number,
  otherCharges: number,
  targetGrandTotal: number,
): { orderDiscountPercent: number; achievableExactly: boolean } {
  const base = recalculateSalesTotals(items, 0, shippingCharge, otherCharges);
  if (base.subtotal <= 0) throw new Error('Cannot solve a discount against a zero subtotal');
  // Note: the order discount is applied against the tax-inclusive `subtotal`
  // by recalculateSalesTotals, so that is deliberately the base used here.

  const rawPercent = (100 * (base.subtotal + base.shippingCharge + base.otherCharges - targetGrandTotal)) / base.subtotal;
  const clamped = Math.min(100, Math.max(0, rawPercent));
  return { orderDiscountPercent: round(clamped), achievableExactly: rawPercent >= 0 && rawPercent <= 100 };
}
