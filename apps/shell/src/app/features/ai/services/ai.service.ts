import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse } from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type {
  AiBackfillOutcome,
  AiDashboard,
  AiEntityType,
  AiModelType,
  AiModelsView,
  AiPrediction,
  AiSettings,
  AiTrainingOutcome,
} from '../models/ai.models';

@Injectable({ providedIn: 'root' })
export class AiService {
  private readonly api = inject(ApiService);

  dashboard(): Observable<ApiResponse<AiDashboard>> {
    return this.api.get<AiDashboard>('/ai/dashboard');
  }

  /** The cached prediction. Null when AI is switched off for the tenant. */
  leadPrediction(leadId: string): Observable<ApiResponse<AiPrediction | null>> {
    return this.api.get<AiPrediction | null>(`/ai/leads/${leadId}/prediction`);
  }
  opportunityPrediction(opportunityId: string): Observable<ApiResponse<AiPrediction | null>> {
    return this.api.get<AiPrediction | null>(`/ai/opportunities/${opportunityId}/prediction`);
  }

  /** Forces a recompute, bypassing the cache — the "Re-score" button. */
  rescoreLead(leadId: string): Observable<ApiResponse<AiPrediction | null>> {
    return this.api.post<AiPrediction | null>(`/ai/leads/${leadId}/predict`, {});
  }
  rescoreOpportunity(opportunityId: string): Observable<ApiResponse<AiPrediction | null>> {
    return this.api.post<AiPrediction | null>(`/ai/opportunities/${opportunityId}/predict`, {});
  }

  /** Bulk lookup for list screens — one request for a whole page of rows. */
  predictions(entityType: AiEntityType, entityIds: string[]): Observable<ApiResponse<Record<string, AiPrediction>>> {
    return this.api.get<Record<string, AiPrediction>>('/ai/predictions', {
      entityType,
      entityIds: entityIds.join(','),
    } as ApiQueryParams);
  }

  settings(): Observable<ApiResponse<AiSettings>> {
    return this.api.get<AiSettings>('/ai/settings');
  }
  updateSettings(body: Partial<AiSettings>): Observable<ApiResponse<AiSettings>> {
    return this.api.patch<AiSettings>('/ai/settings', body);
  }

  /** One bounded slice of the catch-up scoring run; the caller loops until `remaining` is 0. */
  backfill(entityType: AiEntityType, max = 250): Observable<ApiResponse<AiBackfillOutcome>> {
    return this.api.post<AiBackfillOutcome>('/ai/backfill', { entityType, max });
  }

  models(): Observable<ApiResponse<AiModelsView>> {
    return this.api.get<AiModelsView>('/ai/models');
  }
  train(modelType: AiModelType): Observable<ApiResponse<AiTrainingOutcome>> {
    return this.api.post<AiTrainingOutcome>('/ai/models/train', { modelType });
  }

  feedback(entityType: AiEntityType, entityId: string, verdict: 'CORRECT' | 'INCORRECT' | 'NOT_USEFUL', comment?: string) {
    return this.api.post('/ai/feedback', { entityType, entityId, verdict, comment });
  }
}
