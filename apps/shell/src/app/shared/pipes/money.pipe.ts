import { Pipe, type PipeTransform } from '@angular/core';

import {
  formatCompactMoney,
  formatMoney,
  formatPercent,
  formatQuantity,
  type MoneyInput,
} from '../utils/money.util';

/**
 * `{{ row.grandTotal | money }}` -> ₹1,29,420.00
 * `{{ row.grandTotal | money: 'compact' }}` -> ₹1.29 L
 * `{{ row.grandTotal | money: 'plain' }}` -> 1,29,420.00   (no symbol)
 *
 * Pure, so it re-runs only when the value changes.
 */
@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(value: MoneyInput, mode: 'full' | 'compact' | 'plain' = 'full', blank = '—'): string {
    switch (mode) {
      case 'compact':
        return formatCompactMoney(value, { blank });
      case 'plain':
        return formatMoney(value, { symbol: false, blank });
      default:
        return formatMoney(value, { blank });
    }
  }
}

/** `{{ item.quantity | qty }}` -> 1,250 or 12.5 */
@Pipe({ name: 'qty' })
export class QuantityPipe implements PipeTransform {
  transform(value: MoneyInput, blank = '—'): string {
    return formatQuantity(value, blank);
  }
}

/** `{{ row.discountPercent | pct }}` -> 5.9% */
@Pipe({ name: 'pct' })
export class PercentValuePipe implements PipeTransform {
  transform(value: MoneyInput, blank = '—'): string {
    return formatPercent(value, blank);
  }
}
