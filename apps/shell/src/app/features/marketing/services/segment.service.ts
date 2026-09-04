import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  ApplySegmentInput,
  ConsentChannel,
  CreateSegmentInput,
  Paginated,
  RecordConsentInput,
  SegmentListQuery,
  UpdateSegmentInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type {
  ApplySegmentResult,
  ConsentHistory,
  ConsentRecord,
  Segment,
  SegmentPreview,
} from '../models/segment.models';

@Injectable({ providedIn: 'root' })
export class SegmentService {
  private readonly api = inject(ApiService);

  list(filters: Partial<SegmentListQuery>): Observable<ApiResponse<Paginated<Segment>>> {
    return this.api.get<Paginated<Segment>>('/marketing/segments', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<Segment>> {
    return this.api.get<Segment>(`/marketing/segments/${id}`);
  }
  create(body: CreateSegmentInput): Observable<ApiResponse<Segment>> {
    return this.api.post<Segment>('/marketing/segments', body);
  }
  update(id: string, body: UpdateSegmentInput): Observable<ApiResponse<Segment>> {
    return this.api.patch<Segment>(`/marketing/segments/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/marketing/segments/${id}`);
  }

  /** Who the segment reaches now. Pass a channel to see the consent split. */
  preview(id: string, channel?: ConsentChannel, sampleSize = 10): Observable<ApiResponse<SegmentPreview>> {
    return this.api.get<SegmentPreview>(`/marketing/segments/${id}/preview`, {
      ...(channel ? { channel } : {}),
      sampleSize,
    } as ApiQueryParams);
  }

  /** Copies a segment's current members into a campaign's audience. */
  applyToCampaign(campaignId: string, body: ApplySegmentInput): Observable<ApiResponse<ApplySegmentResult>> {
    return this.api.post<ApplySegmentResult>(`/crm/campaigns/${campaignId}/apply-segment`, body);
  }
}

@Injectable({ providedIn: 'root' })
export class ConsentService {
  private readonly api = inject(ApiService);

  /** The full decision history for one subject, plus where they currently stand. */
  history(subject: { leadId?: string; contactId?: string }): Observable<ApiResponse<ConsentHistory>> {
    return this.api.get<ConsentHistory>('/marketing/consent', subject as ApiQueryParams);
  }

  record(body: RecordConsentInput): Observable<ApiResponse<ConsentRecord>> {
    return this.api.post<ConsentRecord>('/marketing/consent', body);
  }

  /** The suppression register — everyone currently opted out. */
  optOuts(channel?: ConsentChannel): Observable<ApiResponse<ConsentRecord[]>> {
    return this.api.get<ConsentRecord[]>('/marketing/consent/opt-outs', (channel ? { channel } : {}) as ApiQueryParams);
  }
}
