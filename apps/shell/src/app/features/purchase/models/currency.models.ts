import type { Numeric } from './purchase.models';

export interface Currency {
  id: string;
  code: string;
  name: string;
  symbol: string | null;
  decimalPlaces: number;
  isBaseCurrency: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface ExchangeRateRow {
  id: string;
  fromCurrencyId: string;
  fromCode: string;
  toCurrencyId: string;
  toCode: string;
  rate: Numeric;
  effectiveDate: string;
  source: string | null;
  createdAt: string;
}

export interface ResolvedRate {
  rate: Numeric;
  effectiveDate: string;
  identity: boolean;
  /** True when derived as the reciprocal of the opposite direction. */
  inverted?: boolean;
}

export interface PaymentTerm {
  id: string;
  code: string;
  name: string;
  days: number;
  description: string | null;
  isActive: boolean;
  createdAt: string;
}
