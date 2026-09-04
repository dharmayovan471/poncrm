const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n]!;
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return ones === 0 ? TENS[tens]! : `${TENS[tens]} ${ONES[ones]}`;
}

function threeDigits(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds === 0) return twoDigits(rest);
  return rest === 0 ? `${ONES[hundreds]} Hundred` : `${ONES[hundreds]} Hundred ${twoDigits(rest)}`;
}

/**
 * Spells a whole number using the Indian system (thousand / lakh / crore),
 * matching the convention the spec's own example uses:
 *   125000 → "One Lakh Twenty Five Thousand"
 *
 * Deliberately not the short scale (million/billion) — an Indian GST invoice
 * is expected to read in lakhs and crores.
 */
function spellIndian(value: number): string {
  if (value === 0) return 'Zero';

  const crore = Math.floor(value / 10_000_000);
  const lakh = Math.floor((value % 10_000_000) / 100_000);
  const thousand = Math.floor((value % 100_000) / 1000);
  const rest = value % 1000;

  const parts: string[] = [];
  if (crore > 0) parts.push(`${spellIndian(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest > 0) parts.push(threeDigits(rest));

  return parts.join(' ');
}

/**
 * Renders a money amount as words for a printed document, e.g.
 *   amountInWords(125000, 'INR') → "Indian Rupees One Lakh Twenty Five Thousand Only"
 *   amountInWords(1250.50, 'INR') → "Indian Rupees One Thousand Two Hundred Fifty and Fifty Paise Only"
 *
 * Falls back to a generic phrasing for currencies whose sub-unit name we
 * don't know, rather than inventing one.
 */
export function amountInWords(amount: number, currency = 'INR'): string {
  const negative = amount < 0;
  const absolute = Math.abs(amount);

  const whole = Math.floor(absolute);
  // Rounded, not truncated — 0.995 is 100 paise, not 99.
  const fraction = Math.round((absolute - whole) * 100);

  const names: Record<string, { major: string; minor: string }> = {
    INR: { major: 'Indian Rupees', minor: 'Paise' },
    USD: { major: 'US Dollars', minor: 'Cents' },
    EUR: { major: 'Euros', minor: 'Cents' },
    GBP: { major: 'Pounds', minor: 'Pence' },
  };
  const name = names[currency.toUpperCase()];
  const majorLabel = name?.major ?? currency.toUpperCase();
  const minorLabel = name?.minor ?? 'Cents';

  // A rounded fraction of 100 rolls into the whole part.
  const adjustedWhole = fraction === 100 ? whole + 1 : whole;
  const adjustedFraction = fraction === 100 ? 0 : fraction;

  let words = `${majorLabel} ${spellIndian(adjustedWhole)}`;
  if (adjustedFraction > 0) words += ` and ${twoDigits(adjustedFraction)} ${minorLabel}`;
  words += ' Only';

  return negative ? `Minus ${words}` : words;
}