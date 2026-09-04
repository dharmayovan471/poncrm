import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, CreateRoleInput, Paginated, RoleListQuery, SetRolePermissionsInput, UpdateRoleInput } from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { AssignablePermission, Role, RoleDetail } from '../models/role.models';

@Injectable({ providedIn: 'root' })
export class RoleService {
  private readonly api = inject(ApiService);

  list(filters: Partial<RoleListQuery>): Observable<ApiResponse<Paginated<Role>>> {
    return this.api.get<Paginated<Role>>('/tenant/roles', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<RoleDetail>> {
    return this.api.get<RoleDetail>(`/tenant/roles/${id}`);
  }
  create(body: CreateRoleInput): Observable<ApiResponse<Role>> {
    return this.api.post<Role>('/tenant/roles', body);
  }
  update(id: string, body: UpdateRoleInput): Observable<ApiResponse<Role>> {
    return this.api.patch<Role>(`/tenant/roles/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/tenant/roles/${id}`);
  }

  /** Replaces the role's entire permission set — the matrix is a whole grid. */
  setPermissions(id: string, body: SetRolePermissionsInput): Observable<ApiResponse<RoleDetail>> {
    return this.api.put<RoleDetail>(`/tenant/roles/${id}/permissions`, body);
  }

  /** The catalog a tenant may actually grant — platform-only codes excluded server-side. */
  assignablePermissions(): Observable<ApiResponse<AssignablePermission[]>> {
    return this.api.get<AssignablePermission[]>('/tenant/permissions');
  }
}
