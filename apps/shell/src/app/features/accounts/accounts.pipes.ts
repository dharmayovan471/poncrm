import { Pipe, type PipeTransform } from '@angular/core';

import { formatMoney } from '../../shared/utils/money.util';

/** Indian-grouped amount without the ₹ (column headers already say it). Zero shows as a dash. */
@Pipe({ name: 'accAmount' })
export class AccAmountPipe implements PipeTransform {
  transform(value: string | number | null | undefined, zeroAsDash = true): string {
    const n = Number(value ?? 0);
    if (zeroAsDash && n === 0) return '—';
    return formatMoney(Math.abs(n), { symbol: false });
  }
}

/** A signed balance the way Tally prints it: `12,500.00 Dr`. */
@Pipe({ name: 'drCr' })
export class DrCrPipe implements PipeTransform {
  transform(value: string | number | null | undefined): string {
    const n = Number(value ?? 0);
    if (n === 0) return '0.00';
    return `${formatMoney(Math.abs(n), { symbol: false })} ${n > 0 ? 'Dr' : 'Cr'}`;
  }
}
