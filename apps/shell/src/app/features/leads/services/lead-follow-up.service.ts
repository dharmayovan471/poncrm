import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  CancelFollowUpInput,
  CompleteFollowUpInput,
  CreateLeadFollowUpInput,
  EditFollowUpInput,
  FollowUpListQuery,
  Paginated,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { FollowUpWithLead, LeadFollowUp } from '../models/lead.models';

/** Covers the lead- and opportunity-scoped follow-up endpoints plus the cross-parent `/api/tenant/follow-ups` list. */
@Injectable({ providedIn: 'root' })
export class LeadFollowUpService {
  private readonly api = inject(ApiService);

  listForLead(leadId: string): Observable<ApiResponse<LeadFollowUp[]>> {
    return this.api.get<LeadFollowUp[]>(`/tenant/leads/${leadId}/follow-ups`);
  }

  createForLead(leadId: string, body: CreateLeadFollowUpInput): Observable<ApiResponse<LeadFollowUp>> {
    return this.api.post<LeadFollowUp>(`/tenant/leads/${leadId}/follow-ups`, body);
  }

  listForOpportunity(opportunityId: string): Observable<ApiResponse<LeadFollowUp[]>> {
    return this.api.get<LeadFollowUp[]>(`/crm/opportunities/${opportunityId}/follow-ups`);
  }

  createForOpportunity(opportunityId: string, body: CreateLeadFollowUpInput): Observable<ApiResponse<LeadFollowUp>> {
    return this.api.post<LeadFollowUp>(`/crm/opportunities/${opportunityId}/follow-ups`, body);
  }

  list(filters: Partial<FollowUpListQuery>): Observable<ApiResponse<Paginated<FollowUpWithLead>>> {
    return this.api.get<Paginated<FollowUpWithLead>>('/tenant/follow-ups', filters as ApiQueryParams);
  }

  edit(id: string, body: EditFollowUpInput): Observable<ApiResponse<LeadFollowUp>> {
    return this.api.patch<LeadFollowUp>(`/tenant/follow-ups/${id}`, body);
  }

  complete(id: string, body: CompleteFollowUpInput): Observable<ApiResponse<LeadFollowUp>> {
    return this.api.post<LeadFollowUp>(`/tenant/follow-ups/${id}/complete`, body);
  }

  cancel(id: string, body: CancelFollowUpInput): Observable<ApiResponse<LeadFollowUp>> {
    return this.api.post<LeadFollowUp>(`/tenant/follow-ups/${id}/cancel`, body);
  }
}
