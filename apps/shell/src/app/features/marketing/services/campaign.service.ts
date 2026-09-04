import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  AddCampaignMembersInput,
  ApiResponse,
  CampaignListQuery,
  CampaignMemberListQuery,
  ChangeCampaignStatusInput,
  ConvertMemberToLeadInput,
  CreateCampaignExpenseInput,
  CreateCampaignInput,
  DecideCampaignExpenseInput,
  Paginated,
  RecordResponseInput,
  UpdateCampaignExpenseInput,
  UpdateCampaignInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type {
  AddMembersResult,
  Campaign,
  CampaignDetail,
  CampaignExpense,
  CampaignMember,
} from '../models/campaign.models';

@Injectable({ providedIn: 'root' })
export class CampaignService {
  private readonly api = inject(ApiService);

  list(filters: Partial<CampaignListQuery>): Observable<ApiResponse<Paginated<Campaign>>> {
    return this.api.get<Paginated<Campaign>>('/crm/campaigns', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<CampaignDetail>> {
    return this.api.get<CampaignDetail>(`/crm/campaigns/${id}`);
  }
  create(body: CreateCampaignInput): Observable<ApiResponse<Campaign>> {
    return this.api.post<Campaign>('/crm/campaigns', body);
  }
  update(id: string, body: UpdateCampaignInput): Observable<ApiResponse<Campaign>> {
    return this.api.patch<Campaign>(`/crm/campaigns/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/crm/campaigns/${id}`);
  }

  /** Moves the campaign through its lifecycle. The server refuses illegal jumps. */
  changeStatus(id: string, body: ChangeCampaignStatusInput): Observable<ApiResponse<CampaignDetail>> {
    return this.api.post<CampaignDetail>(`/crm/campaigns/${id}/status`, body);
  }

  members(id: string, filters: Partial<CampaignMemberListQuery>): Observable<ApiResponse<Paginated<CampaignMember>>> {
    return this.api.get<Paginated<CampaignMember>>(`/crm/campaigns/${id}/members`, filters as ApiQueryParams);
  }
  addMembers(id: string, body: AddCampaignMembersInput): Observable<ApiResponse<AddMembersResult>> {
    return this.api.post<AddMembersResult>(`/crm/campaigns/${id}/members`, body);
  }
  removeMember(memberId: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/crm/campaign-members/${memberId}`);
  }
  recordResponse(memberId: string, body: RecordResponseInput): Observable<ApiResponse<CampaignMember>> {
    return this.api.post<CampaignMember>(`/crm/campaign-members/${memberId}/response`, body);
  }
  /** The Marketing → CRM handover: an audience member becomes a lead. */
  convertToLead(memberId: string, body: ConvertMemberToLeadInput): Observable<ApiResponse<{ id: string; leadNumber: string }>> {
    return this.api.post<{ id: string; leadNumber: string }>(`/crm/campaign-members/${memberId}/convert-to-lead`, body);
  }

  expenses(id: string): Observable<ApiResponse<CampaignExpense[]>> {
    return this.api.get<CampaignExpense[]>(`/crm/campaigns/${id}/expenses`);
  }
  createExpense(id: string, body: CreateCampaignExpenseInput): Observable<ApiResponse<CampaignExpense>> {
    return this.api.post<CampaignExpense>(`/crm/campaigns/${id}/expenses`, body);
  }
  updateExpense(expenseId: string, body: UpdateCampaignExpenseInput): Observable<ApiResponse<CampaignExpense>> {
    return this.api.patch<CampaignExpense>(`/crm/campaign-expenses/${expenseId}`, body);
  }
  submitExpense(expenseId: string): Observable<ApiResponse<CampaignExpense>> {
    return this.api.post<CampaignExpense>(`/crm/campaign-expenses/${expenseId}/submit`, {});
  }
  decideExpense(expenseId: string, body: DecideCampaignExpenseInput): Observable<ApiResponse<CampaignExpense>> {
    return this.api.post<CampaignExpense>(`/crm/campaign-expenses/${expenseId}/approve`, body);
  }
  /** Posting is what makes an approved expense count against the budget. */
  postExpense(expenseId: string): Observable<ApiResponse<CampaignExpense>> {
    return this.api.post<CampaignExpense>(`/crm/campaign-expenses/${expenseId}/post`, {});
  }
}
