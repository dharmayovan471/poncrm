/**
 * One way to render money, for the whole product.
 *
 * Before this, six components each carried their own copy of a "compact"
 * helper and they did not agree: the CRM dashboard rendered ₹1.29 L where the
 * Sales dashboard rendered 129.4K for the same figure, and list screens printed
 * the raw `129420.00` straight from the API. Money is the most-read thing on
 * these screens, so that inconsistency is most of what made the modules feel
 * like separate products.
 *
 * Indian conventions throughout — lakh/crore grouping and units — because the
 * rest of the product already commits to them (en-IN grouping on printed
 * documents, lakh-based amount-in-words).
 */

/** Postgres `numeric` arrives as a string; everything here accepts either. */
export type MoneyInput = number | string | null | undefined;

export function toNumber(value: MoneyInput): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string' && value.trim() !== '') {
    // Tolerate an already-formatted figure round-tripping through here.
    const n = Number(value.replace(/[,₹\s]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

export interface MoneyOptions {
  /** Prefix with ₹. Off for a column whose header already says the currency. */
  symbol?: boolean;
  /** Decimal places. Defaults to 2 — money is rarely honest at 0. */
  decimals?: number;
  /** What to show for null/undefined. An em dash, not "₹0.00", which is a real amount. */
  blank?: string;
}

/**
 * Full precision with Indian grouping: `₹1,29,420.00`.
 *
 * Null and undefined render as the blank placeholder rather than zero —
 * "not entered" and "nothing" are different facts and a total of ₹0.00 that
 * actually means "unknown" is the kind of thing people act on.
 */
export function formatMoney(value: MoneyInput, options: MoneyOptions = {}): string {
  const { symbol = true, decimals = 2, blank = '—' } = options;
  if (value === null || value === undefined || value === '') return blank;

  const n = toNumber(value);
  const formatted = Math.abs(n).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  // The sign goes outside the symbol: −₹500, never ₹−500.
  return `${n < 0 ? '−' : ''}${symbol ? '₹' : ''}${formatted}`;
}

/**
 * Shortened for dashboards and chart axes: `₹1.29 Cr`, `₹4.5 L`, `₹12.4K`.
 *
 * Thresholds are the Indian ones, matching the grouping `formatMoney` uses —
 * a figure shown as `₹1,29,420` in a table must not become `129.4K` on the
 * dashboard beside it.
 */
export function formatCompactMoney(value: MoneyInput, options: MoneyOptions = {}): string {
  const { symbol = true, blank = '—' } = options;
  if (value === null || value === undefined || value === '') return blank;

  const n = toNumber(value);
  const sign = n < 0 ? '−' : '';
  const abs = Math.abs(n);
  const prefix = `${sign}${symbol ? '₹' : ''}`;

  if (abs >= 1_00_00_000) return `${prefix}${(abs / 1_00_00_000).toFixed(2)} Cr`;
  if (abs >= 1_00_000) return `${prefix}${(abs / 1_00_000).toFixed(2)} L`;
  if (abs >= 1_000) return `${prefix}${(abs / 1_000).toFixed(1)}K`;
  return `${prefix}${abs.toFixed(0)}`;
}

/** Quantities: grouped, but without forcing decimals onto whole numbers. */
export function formatQuantity(value: MoneyInput, blank = '—'): string {
  if (value === null || value === undefined || value === '') return blank;
  const n = toNumber(value);
  return Number.isInteger(n)
    ? n.toLocaleString('en-IN')
    : n.toLocaleString('en-IN', { maximumFractionDigits: 4 });
}

/** Percentages, to one place: `5.9%`. */
export function formatPercent(value: MoneyInput, blank = '—'): string {
  if (value === null || value === undefined || value === '') return blank;
  return `${toNumber(value).toFixed(1)}%`;
}
