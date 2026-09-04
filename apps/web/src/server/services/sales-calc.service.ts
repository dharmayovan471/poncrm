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
  orderDiscountAmount: number;
  taxAmount: number;
  shippingCharge: number;
  otherCharges: number;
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
): SalesComputedTotals {
  const lines: SalesComputedLine[] = items.map((item) => {
    const gross = round(item.quantity * item.unitRate);
    const discountAmount = round((gross * (item.discountPercent ?? 0)) / 100);
    const taxable = round(gross - discountAmount);
    const taxAmount = round((taxable * (item.taxPercent ?? 0)) / 100);
    return { gross, discountAmount, taxable, taxAmount, lineTotal: round(taxable + taxAmount) };
  });

  const subtotal = round(lines.reduce((acc, line) => acc + line.lineTotal, 0));
  const orderDiscountAmount = round((subtotal * orderDiscountPercent) / 100);
  const taxAmount = round(lines.reduce((acc, line) => acc + line.taxAmount, 0));
  const shipping = round(shippingCharge);
  const other = round(otherCharges);

  const beforeRounding = round(subtotal - orderDiscountAmount + shipping + other);
  const grandTotal = Math.round(beforeRounding);
  const roundOff = round(grandTotal - beforeRounding);

  return { lines, subtotal, orderDiscountAmount, taxAmount, shippingCharge: shipping, otherCharges: other, roundOff, grandTotal };
}
