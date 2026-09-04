import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, ReportColumn, ReportDefinition, ReportFilterKey } from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';

export interface ReportRunResult {
  definition: ReportDefinition & { columns: ReportColumn[]; filters: ReportFilterKey[] };
  rows: Record<string, unknown>[];
  /** Totals across every matching row, not just the page. */
  totals: Record<string, number>;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export type ReportFilters = Partial<Record<ReportFilterKey | 'days' | 'page' | 'pageSize', string | number | undefined>>;

@Injectable({ providedIn: 'root' })
export class ReportService {
  private readonly api = inject(ApiService);

  /** The catalogue that drives the Reports menu. */
  catalogue(): Observable<ApiResponse<ReportDefinition[]>> {
    return this.api.get<ReportDefinition[]>('/reports');
  }

  run(id: string, filters: ReportFilters): Observable<ApiResponse<ReportRunResult>> {
    return this.api.get<ReportRunResult>(`/reports/${id}`, filters as ApiQueryParams);
  }

  /**
   * Same-origin, cookie-authenticated CSV URL. Used with a real anchor rather
   * than fetch+blob so the browser handles the download and the server keeps
   * control of the filename.
   */
  exportUrl(id: string, filters: ReportFilters): string {
    const withoutPaging = { ...filters };
    delete withoutPaging.page;
    delete withoutPaging.pageSize;
    return `${this.api.toApiPath(`/reports/${id}/export`)}${this.api.toQueryString(withoutPaging as ApiQueryParams)}`;
  }
}
