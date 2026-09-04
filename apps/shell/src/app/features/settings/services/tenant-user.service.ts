import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  CreateTenantUserInput,
  Paginated,
  ResetTenantUserPasswordInput,
  SetUserRolesInput,
  TenantUserListQuery,
  UpdateTenantUserInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { TenantUserDetail, TenantUserListItem } from '../models/tenant-user.models';

@Injectable({ providedIn: 'root' })
export class TenantUserService {
  private readonly api = inject(ApiService);

  list(filters: Partial<TenantUserListQuery>): Observable<ApiResponse<Paginated<TenantUserListItem>>> {
    return this.api.get<Paginated<TenantUserListItem>>('/tenant/users', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<TenantUserDetail>> {
    return this.api.get<TenantUserDetail>(`/tenant/users/${id}`);
  }
  create(body: CreateTenantUserInput): Observable<ApiResponse<TenantUserDetail>> {
    return this.api.post<TenantUserDetail>('/tenant/users', body);
  }
  update(id: string, body: UpdateTenantUserInput): Observable<ApiResponse<TenantUserDetail>> {
    return this.api.patch<TenantUserDetail>(`/tenant/users/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/tenant/users/${id}`);
  }

  /** Replaces the user's entire role set — the picker is a checklist, not a diff. */
  setRoles(id: string, body: SetUserRolesInput): Observable<ApiResponse<TenantUserDetail>> {
    return this.api.put<TenantUserDetail>(`/tenant/users/${id}/roles`, body);
  }

  resetPassword(id: string, body: ResetTenantUserPasswordInput): Observable<ApiResponse<{ message: string }>> {
    return this.api.post<{ message: string }>(`/tenant/users/${id}/reset-password`, body);
  }
}
