import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, CancelTaskInput, CreateTaskInput, Paginated, TaskListQuery, UpdateTaskInput } from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { CrmTask } from '../models/task.models';

@Injectable({ providedIn: 'root' })
export class TaskService {
  private readonly api = inject(ApiService);

  list(filters: Partial<TaskListQuery>): Observable<ApiResponse<Paginated<CrmTask>>> {
    return this.api.get<Paginated<CrmTask>>('/tenant/tasks', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<CrmTask>> {
    return this.api.get<CrmTask>(`/tenant/tasks/${id}`);
  }
  create(body: CreateTaskInput): Observable<ApiResponse<CrmTask>> {
    return this.api.post<CrmTask>('/tenant/tasks', body);
  }
  update(id: string, body: UpdateTaskInput): Observable<ApiResponse<CrmTask>> {
    return this.api.patch<CrmTask>(`/tenant/tasks/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/tenant/tasks/${id}`);
  }
  complete(id: string): Observable<ApiResponse<CrmTask>> {
    return this.api.post<CrmTask>(`/tenant/tasks/${id}/complete`, {});
  }
  cancel(id: string, body: CancelTaskInput): Observable<ApiResponse<CrmTask>> {
    return this.api.post<CrmTask>(`/tenant/tasks/${id}/cancel`, body);
  }
}
