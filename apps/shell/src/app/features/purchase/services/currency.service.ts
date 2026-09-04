import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  CreateCurrencyInput,
  CreateExchangeRateInput,
  CreatePaymentTermInput,
  CurrencyListQuery,
  ExchangeRateListQuery,
  Paginated,
  PaymentTermListQuery,
  UpdateCurrencyInput,
  UpdateExchangeRateInput,
  UpdatePaymentTermInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { Currency, ExchangeRateRow, PaymentTerm, ResolvedRate } from '../models/currency.models';

@Injectable({ providedIn: 'root' })
export class CurrencyService {
  private readonly api = inject(ApiService);

  list(filters: Partial<CurrencyListQuery>): Observable<ApiResponse<Paginated<Currency>>> {
    return this.api.get<Paginated<Currency>>('/masters/currencies', filters as ApiQueryParams);
  }
  create(body: CreateCurrencyInput): Observable<ApiResponse<Currency>> {
    return this.api.post<Currency>('/masters/currencies', body);
  }
  update(id: string, body: UpdateCurrencyInput): Observable<ApiResponse<Currency>> {
    return this.api.patch<Currency>(`/masters/currencies/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/masters/currencies/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class ExchangeRateService {
  private readonly api = inject(ApiService);

  list(filters: Partial<ExchangeRateListQuery>): Observable<ApiResponse<Paginated<ExchangeRateRow>>> {
    return this.api.get<Paginated<ExchangeRateRow>>('/masters/exchange-rates', filters as ApiQueryParams);
  }
  create(body: CreateExchangeRateInput): Observable<ApiResponse<ExchangeRateRow>> {
    return this.api.post<ExchangeRateRow>('/masters/exchange-rates', body);
  }
  update(id: string, body: UpdateExchangeRateInput): Observable<ApiResponse<ExchangeRateRow>> {
    return this.api.patch<ExchangeRateRow>(`/masters/exchange-rates/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/masters/exchange-rates/${id}`);
  }
  /** The rate in force for a pair on a date. */
  resolve(fromCurrencyId: string, toCurrencyId: string, onDate: string): Observable<ApiResponse<ResolvedRate>> {
    return this.api.get<ResolvedRate>('/masters/exchange-rates/resolve', { fromCurrencyId, toCurrencyId, onDate });
  }
}

@Injectable({ providedIn: 'root' })
export class PaymentTermService {
  private readonly api = inject(ApiService);

  list(filters: Partial<PaymentTermListQuery>): Observable<ApiResponse<Paginated<PaymentTerm>>> {
    return this.api.get<Paginated<PaymentTerm>>('/masters/payment-terms', filters as ApiQueryParams);
  }
  create(body: CreatePaymentTermInput): Observable<ApiResponse<PaymentTerm>> {
    return this.api.post<PaymentTerm>('/masters/payment-terms', body);
  }
  update(id: string, body: UpdatePaymentTermInput): Observable<ApiResponse<PaymentTerm>> {
    return this.api.patch<PaymentTerm>(`/masters/payment-terms/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/masters/payment-terms/${id}`);
  }
}
