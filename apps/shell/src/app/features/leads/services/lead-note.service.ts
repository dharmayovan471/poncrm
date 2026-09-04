import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, CreateLeadNoteInput } from '@pon/shared';

import { ApiService } from '../../../core/api/api.service';
import type { LeadNote } from '../models/lead.models';

@Injectable({ providedIn: 'root' })
export class LeadNoteService {
  private readonly api = inject(ApiService);

  list(leadId: string): Observable<ApiResponse<LeadNote[]>> {
    return this.api.get<LeadNote[]>(`/tenant/leads/${leadId}/notes`);
  }

  create(leadId: string, body: CreateLeadNoteInput): Observable<ApiResponse<LeadNote>> {
    return this.api.post<LeadNote>(`/tenant/leads/${leadId}/notes`, body);
  }
}
