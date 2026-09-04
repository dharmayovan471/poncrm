import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, CreateLeadActivityInput } from '@pon/shared';

import { ApiService } from '../../../core/api/api.service';
import type { LeadActivity } from '../models/lead.models';

@Injectable({ providedIn: 'root' })
export class LeadActivityService {
  private readonly api = inject(ApiService);

  list(leadId: string): Observable<ApiResponse<LeadActivity[]>> {
    return this.api.get<LeadActivity[]>(`/tenant/leads/${leadId}/activities`);
  }

  create(leadId: string, body: CreateLeadActivityInput): Observable<ApiResponse<LeadActivity>> {
    return this.api.post<LeadActivity>(`/tenant/leads/${leadId}/activities`, body);
  }
}
