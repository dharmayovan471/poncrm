import { Injectable, inject } from '@angular/core';
import type { ApiResponse, CreateEmployeeMovementInput, EmployeeMovementListQuery } from '@pon/shared';
import type { Observable } from 'rxjs';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { EmployeeMovement } from '../models/employee-movement.models';

@Injectable({ providedIn: 'root' })
export class EmployeeMovementService {
  private readonly api = inject(ApiService);

  list(query: Partial<EmployeeMovementListQuery> = {}): Observable<ApiResponse<{ items: EmployeeMovement[]; page: number; pageSize: number }>> {
    return this.api.get<{ items: EmployeeMovement[]; page: number; pageSize: number }>('/hrms/employee-movements', query as ApiQueryParams);
  }

  create(body: CreateEmployeeMovementInput): Observable<ApiResponse<EmployeeMovement>> {
    return this.api.post<EmployeeMovement>('/hrms/employee-movements', body);
  }
}
