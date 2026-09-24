import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, CreateLeadDocumentInput } from '@pon/shared';

import { ApiService } from '../../../core/api/api.service';
import type { LeadDocument } from '../models/lead.models';

@Injectable({ providedIn: 'root' })
export class LeadDocumentService {
  private readonly api = inject(ApiService);

  list(leadId: string): Observable<ApiResponse<LeadDocument[]>> {
    return this.api.get<LeadDocument[]>(`/tenant/leads/${leadId}/documents`);
  }

  create(leadId: string, body: CreateLeadDocumentInput): Observable<ApiResponse<LeadDocument>> {
    return this.api.post<LeadDocument>(`/tenant/leads/${leadId}/documents`, body);
  }

  delete(leadId: string, docId: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/tenant/leads/${leadId}/documents/${docId}`);
  }

  /* The same document list on an Opportunity. */
  listForOpportunity(opportunityId: string): Observable<ApiResponse<LeadDocument[]>> {
    return this.api.get<LeadDocument[]>(`/crm/opportunities/${opportunityId}/documents`);
  }
  createForOpportunity(opportunityId: string, body: CreateLeadDocumentInput): Observable<ApiResponse<LeadDocument>> {
    return this.api.post<LeadDocument>(`/crm/opportunities/${opportunityId}/documents`, body);
  }
  deleteForOpportunity(opportunityId: string, docId: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/crm/opportunities/${opportunityId}/documents/${docId}`);
  }
}
