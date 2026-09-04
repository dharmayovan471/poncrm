import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  CreateCrmMasterInput,
  CrmMasterListQuery,
  CrmMasterType,
  Paginated,
  ReorderCrmMasterInput,
  SetTeamMembersInput,
  UpdateCrmMasterInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { CrmMasterRow, SalesTeamMember } from '../models/crm-master.models';

/** One client for all ten CRM masters; `type` is the URL segment. */
@Injectable({ providedIn: 'root' })
export class CrmMasterService {
  private readonly api = inject(ApiService);

  list(type: CrmMasterType, filters: Partial<CrmMasterListQuery>): Observable<ApiResponse<Paginated<CrmMasterRow>>> {
    return this.api.get<Paginated<CrmMasterRow>>(`/crm/masters/${type}`, filters as ApiQueryParams);
  }
  get(type: CrmMasterType, id: string): Observable<ApiResponse<CrmMasterRow>> {
    return this.api.get<CrmMasterRow>(`/crm/masters/${type}/${id}`);
  }
  create(type: CrmMasterType, body: CreateCrmMasterInput): Observable<ApiResponse<CrmMasterRow>> {
    return this.api.post<CrmMasterRow>(`/crm/masters/${type}`, body);
  }
  update(type: CrmMasterType, id: string, body: UpdateCrmMasterInput): Observable<ApiResponse<CrmMasterRow>> {
    return this.api.patch<CrmMasterRow>(`/crm/masters/${type}/${id}`, body);
  }
  delete(type: CrmMasterType, id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/crm/masters/${type}/${id}`);
  }
  /** Applies a whole new ordering at once — moving one row shifts the rest. */
  reorder(type: CrmMasterType, body: ReorderCrmMasterInput): Observable<ApiResponse<{ reordered: number }>> {
    return this.api.post<{ reordered: number }>(`/crm/masters/${type}/reorder`, body);
  }

  members(salesTeamId: string): Observable<ApiResponse<SalesTeamMember[]>> {
    return this.api.get<SalesTeamMember[]>(`/crm/sales-teams/${salesTeamId}/members`);
  }
  setMembers(salesTeamId: string, body: SetTeamMembersInput): Observable<ApiResponse<{ members: SalesTeamMember[] }>> {
    return this.api.put<{ members: SalesTeamMember[] }>(`/crm/sales-teams/${salesTeamId}/members`, body);
  }
}
