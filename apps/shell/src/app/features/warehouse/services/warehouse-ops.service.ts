import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  AssignWarehouseScopeInput,
  ConfirmPickInput,
  ConfirmPutawayInput,
  Paginated,
  PickTaskListQuery,
  PutawayTaskListQuery,
  UpdateBusinessTypeInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { PickTaskRow, PutawayTaskRow, UserWarehouseScope, WarehouseDashboardData } from '../models/warehouse-ops.models';

@Injectable({ providedIn: 'root' })
export class WarehouseDashboardService {
  private readonly api = inject(ApiService);

  load(slowMovingThresholdDays?: number): Observable<ApiResponse<WarehouseDashboardData>> {
    return this.api.get<WarehouseDashboardData>('/warehouse/dashboard', { slowMovingThresholdDays });
  }
}

@Injectable({ providedIn: 'root' })
export class PutawayTaskService {
  private readonly api = inject(ApiService);

  list(filters: Partial<PutawayTaskListQuery>): Observable<ApiResponse<Paginated<PutawayTaskRow>>> {
    return this.api.get<Paginated<PutawayTaskRow>>('/warehouse/putaway', filters as ApiQueryParams);
  }
  confirm(id: string, body: ConfirmPutawayInput): Observable<ApiResponse<PutawayTaskRow>> {
    return this.api.post<PutawayTaskRow>(`/warehouse/putaway/${id}/confirm`, body);
  }
}

@Injectable({ providedIn: 'root' })
export class PickTaskService {
  private readonly api = inject(ApiService);

  list(filters: Partial<PickTaskListQuery>): Observable<ApiResponse<Paginated<PickTaskRow>>> {
    return this.api.get<Paginated<PickTaskRow>>('/warehouse/picking', filters as ApiQueryParams);
  }
  confirm(id: string, body: ConfirmPickInput): Observable<ApiResponse<PickTaskRow>> {
    return this.api.post<PickTaskRow>(`/warehouse/picking/${id}/confirm`, body);
  }
}

@Injectable({ providedIn: 'root' })
export class WarehouseAccessScopeService {
  private readonly api = inject(ApiService);

  get(userId: string): Observable<ApiResponse<UserWarehouseScope>> {
    return this.api.get<UserWarehouseScope>(`/warehouse/access-scope/${userId}`);
  }
  assign(userId: string, body: AssignWarehouseScopeInput): Observable<ApiResponse<UserWarehouseScope>> {
    return this.api.put<UserWarehouseScope>(`/warehouse/access-scope/${userId}`, body);
  }
}

@Injectable({ providedIn: 'root' })
export class TenantBusinessTypeService {
  private readonly api = inject(ApiService);

  get(): Observable<ApiResponse<{ businessType: string }>> {
    return this.api.get<{ businessType: string }>('/tenant/business-type');
  }
  update(body: UpdateBusinessTypeInput): Observable<ApiResponse<{ businessType: string }>> {
    return this.api.patch<{ businessType: string }>('/tenant/business-type', body);
  }
}
