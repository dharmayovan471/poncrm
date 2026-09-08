import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, CreateBranchInput, Paginated, UpdateBranchInput } from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { Branch } from '../models/employee.models';

@Injectable({ providedIn: 'root' })
export class BranchService {
  private readonly api = inject(ApiService);

  list(filters: { search?: string; isActive?: boolean; page?: number; pageSize?: number }): Observable<ApiResponse<Paginated<Branch>>> {
    return this.api.get<Paginated<Branch>>('/hrms/organization/branches', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<Branch>> {
    return this.api.get<Branch>(`/hrms/organization/branches/${id}`);
  }
  create(body: CreateBranchInput): Observable<ApiResponse<Branch>> {
    return this.api.post<Branch>('/hrms/organization/branches', body);
  }
  update(id: string, body: UpdateBranchInput): Observable<ApiResponse<Branch>> {
    return this.api.patch<Branch>(`/hrms/organization/branches/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/hrms/organization/branches/${id}`);
  }
}
