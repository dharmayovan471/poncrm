import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  ConvertLeadToOpportunityInput,
  CreateOpportunityInput,
  MoveOpportunityStageInput,
  OpportunityListQuery,
  Paginated,
  PipelineQuery,
  UpdateOpportunityInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { Opportunity, OpportunityDetail, PipelineBoard, PipelineMetrics } from '../models/opportunity.models';

@Injectable({ providedIn: 'root' })
export class OpportunityService {
  private readonly api = inject(ApiService);

  list(filters: Partial<OpportunityListQuery>): Observable<ApiResponse<Paginated<Opportunity>>> {
    return this.api.get<Paginated<Opportunity>>('/crm/opportunities', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<OpportunityDetail>> {
    return this.api.get<OpportunityDetail>(`/crm/opportunities/${id}`);
  }
  create(body: CreateOpportunityInput): Observable<ApiResponse<Opportunity>> {
    return this.api.post<Opportunity>('/crm/opportunities', body);
  }
  update(id: string, body: UpdateOpportunityInput): Observable<ApiResponse<Opportunity>> {
    return this.api.patch<Opportunity>(`/crm/opportunities/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/crm/opportunities/${id}`);
  }

  /** Moves a deal between stages. Every move is recorded in its history. */
  moveStage(id: string, body: MoveOpportunityStageInput): Observable<ApiResponse<OpportunityDetail>> {
    return this.api.post<OpportunityDetail>(`/crm/opportunities/${id}/move-stage`, body);
  }

  board(filters: Partial<PipelineQuery>): Observable<ApiResponse<PipelineBoard>> {
    return this.api.get<PipelineBoard>('/crm/pipeline/board', filters as ApiQueryParams);
  }
  metrics(filters: Partial<PipelineQuery>): Observable<ApiResponse<PipelineMetrics>> {
    return this.api.get<PipelineMetrics>('/crm/pipeline/metrics', filters as ApiQueryParams);
  }

  convertLead(leadId: string, body: ConvertLeadToOpportunityInput): Observable<ApiResponse<Opportunity>> {
    return this.api.post<Opportunity>(`/tenant/leads/${leadId}/convert-to-opportunity`, body);
  }
}
