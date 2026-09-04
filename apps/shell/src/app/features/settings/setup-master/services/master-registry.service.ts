import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, CreateLookupInput, Paginated, UpdateLookupInput } from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../../core/api/api.service';
import type { MasterRow, SetupProgress } from '../models/setup-master.models';

/**
 * Generic CRUD for every registry master via `/api/masters/:type` — the
 * single endpoint that serves all ~55 "simple" masters across all 10 setup
 * modules (both the legacy 'plain' shape and the CRM-style 'system' shape).
 */
@Injectable({ providedIn: 'root' })
export class MasterRegistryService {
  private readonly api = inject(ApiService);

  list(type: string, filters: { search?: string; isActive?: boolean; page?: number; pageSize?: number }): Observable<ApiResponse<Paginated<MasterRow>>> {
    return this.api.get<Paginated<MasterRow>>(`/masters/${type}`, filters as ApiQueryParams);
  }
  create(type: string, body: CreateLookupInput): Observable<ApiResponse<MasterRow>> {
    return this.api.post<MasterRow>(`/masters/${type}`, body);
  }
  update(type: string, id: string, body: UpdateLookupInput): Observable<ApiResponse<MasterRow>> {
    return this.api.patch<MasterRow>(`/masters/${type}/${id}`, body);
  }
  delete(type: string, id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/masters/${type}/${id}`);
  }
}

/** The wizard shell's completion bar/step-rail and resume-where-left-off state. */
@Injectable({ providedIn: 'root' })
export class SetupWizardService {
  private readonly api = inject(ApiService);

  progress(): Observable<ApiResponse<SetupProgress>> {
    return this.api.get<SetupProgress>('/setup/progress');
  }
  getLastStep(): Observable<ApiResponse<{ step: string | null }>> {
    return this.api.get<{ step: string | null }>('/setup/last-step');
  }
  setLastStep(step: string): Observable<ApiResponse<{ step: string }>> {
    return this.api.put<{ step: string }>('/setup/last-step', { step });
  }
}
