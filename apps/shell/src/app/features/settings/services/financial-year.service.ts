import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, CreateFinancialYearInput, FinancialYearListQuery, Paginated, UpdateFinancialYearInput } from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { FinancialYear } from '../models/financial-year.models';

@Injectable({ providedIn: 'root' })
export class FinancialYearService {
  private readonly api = inject(ApiService);

  list(filters: Partial<FinancialYearListQuery> = {}): Observable<ApiResponse<Paginated<FinancialYear>>> {
    return this.api.get<Paginated<FinancialYear>>('/masters/financial-years', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<FinancialYear>> {
    return this.api.get<FinancialYear>(`/masters/financial-years/${id}`);
  }
  create(input: CreateFinancialYearInput): Observable<ApiResponse<FinancialYear>> {
    return this.api.post<FinancialYear>('/masters/financial-years', input);
  }
  update(id: string, input: UpdateFinancialYearInput): Observable<ApiResponse<FinancialYear>> {
    return this.api.patch<FinancialYear>(`/masters/financial-years/${id}`, input);
  }
  setCurrent(id: string): Observable<ApiResponse<FinancialYear>> {
    return this.api.post<FinancialYear>(`/masters/financial-years/${id}/set-current`);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/masters/financial-years/${id}`);
  }
}
