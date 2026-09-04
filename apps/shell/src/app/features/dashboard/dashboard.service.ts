import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse } from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../core/api/api.service';
import type {
  Lead,
  LeadDashboardFilters,
  LeadDashboardOverview,
  LeadDashboardSummary,
  LeadOwnerPerformanceRow,
  LeadSourceAnalysisPoint,
  LeadStatusAnalysisPoint,
  LeadTemperatureAnalysisPoint,
  LeadTrendPoint,
} from '../leads/models/lead.models';

export type TrendGranularity = 'daily' | 'weekly' | 'monthly';

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly api = inject(ApiService);

  summary(): Observable<ApiResponse<LeadDashboardSummary>> {
    return this.api.get<LeadDashboardSummary>('/tenant/dashboard/leads/summary');
  }

  trend(granularity: TrendGranularity = 'monthly'): Observable<ApiResponse<LeadTrendPoint[]>> {
    return this.api.get<LeadTrendPoint[]>('/tenant/dashboard/leads/trend', { granularity });
  }

  sourceAnalysis(): Observable<ApiResponse<LeadSourceAnalysisPoint[]>> {
    return this.api.get<LeadSourceAnalysisPoint[]>('/tenant/dashboard/leads/source-analysis');
  }

  statusAnalysis(): Observable<ApiResponse<LeadStatusAnalysisPoint[]>> {
    return this.api.get<LeadStatusAnalysisPoint[]>('/tenant/dashboard/leads/status-analysis');
  }

  temperatureAnalysis(): Observable<ApiResponse<LeadTemperatureAnalysisPoint[]>> {
    return this.api.get<LeadTemperatureAnalysisPoint[]>('/tenant/dashboard/leads/temperature-analysis');
  }

  ownerPerformance(): Observable<ApiResponse<LeadOwnerPerformanceRow[]>> {
    return this.api.get<LeadOwnerPerformanceRow[]>('/tenant/dashboard/leads/owner-performance');
  }

  highValueLeads(): Observable<ApiResponse<Lead[]>> {
    return this.api.get<Lead[]>('/tenant/dashboard/leads/high-value');
  }

  /** The single aggregated, filtered payload behind the redesigned Lead Dashboard — every widget on that screen reads from this one call. */
  overview(filters: LeadDashboardFilters, granularity: TrendGranularity = 'monthly'): Observable<ApiResponse<LeadDashboardOverview>> {
    return this.api.get<LeadDashboardOverview>('/tenant/dashboard/leads/overview', { ...filters, granularity } as ApiQueryParams);
  }
}
