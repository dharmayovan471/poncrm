import { Injectable, inject } from '@angular/core';
import type {
  ApiResponse,
  CreateOnDutyInput,
  CreateOvertimeClaimInput,
  CreatePermissionInput,
  DecideOvertimeInput,
  DecideRequestInput,
  HrRequestListQuery,
  OvertimeTypeInput,
} from '@pon/shared';
import type { Observable } from 'rxjs';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type {
  OnDutyRequest,
  OvertimeClaim,
  OvertimeType,
  Paged,
  PermissionRequest,
  PermissionUsage,
} from '../models/request.models';

/**
 * On duty, permission and overtime (§28).
 *
 * All three follow the same shape: POST raises a request and changes nothing;
 * POST to the id decides it, and the decision is what writes through to the
 * attendance register; DELETE withdraws one that has not been decided.
 */
@Injectable({ providedIn: 'root' })
export class HrRequestService {
  private readonly api = inject(ApiService);

  /* ------------------------------ on duty ------------------------------ */

  onDuty(query: Partial<HrRequestListQuery> = {}): Observable<ApiResponse<Paged<OnDutyRequest>>> {
    return this.api.get<Paged<OnDutyRequest>>('/hrms/on-duty', query as ApiQueryParams);
  }
  createOnDuty(body: CreateOnDutyInput): Observable<ApiResponse<OnDutyRequest>> {
    return this.api.post<OnDutyRequest>('/hrms/on-duty', body);
  }
  decideOnDuty(id: string, body: DecideRequestInput): Observable<ApiResponse<OnDutyRequest & { daysApplied: number }>> {
    return this.api.post<OnDutyRequest & { daysApplied: number }>(`/hrms/on-duty/${id}`, body);
  }
  cancelOnDuty(id: string): Observable<ApiResponse<OnDutyRequest>> {
    return this.api.delete<OnDutyRequest>(`/hrms/on-duty/${id}`);
  }

  /* ---------------------------- permission ----------------------------- */

  permissions(query: Partial<HrRequestListQuery> = {}): Observable<ApiResponse<Paged<PermissionRequest>>> {
    return this.api.get<Paged<PermissionRequest>>('/hrms/permissions', query as ApiQueryParams);
  }
  /** The month's allowance, so the form can say what is left before anything is typed. */
  permissionUsage(employeeId: string, date: string): Observable<ApiResponse<PermissionUsage>> {
    return this.api.get<PermissionUsage>('/hrms/permissions/usage', { employeeId, date });
  }
  createPermission(body: CreatePermissionInput): Observable<ApiResponse<PermissionRequest>> {
    return this.api.post<PermissionRequest>('/hrms/permissions', body);
  }
  decidePermission(id: string, body: DecideRequestInput): Observable<ApiResponse<PermissionRequest>> {
    return this.api.post<PermissionRequest>(`/hrms/permissions/${id}`, body);
  }
  cancelPermission(id: string): Observable<ApiResponse<PermissionRequest>> {
    return this.api.delete<PermissionRequest>(`/hrms/permissions/${id}`);
  }

  /* ----------------------------- overtime ------------------------------ */

  overtime(query: Partial<HrRequestListQuery> = {}): Observable<ApiResponse<Paged<OvertimeClaim>>> {
    return this.api.get<Paged<OvertimeClaim>>('/hrms/overtime', query as ApiQueryParams);
  }
  createOvertime(body: CreateOvertimeClaimInput): Observable<ApiResponse<OvertimeClaim>> {
    return this.api.post<OvertimeClaim>('/hrms/overtime', body);
  }
  /** An approval may cut the minutes back; it can never raise them above the claim. */
  decideOvertime(id: string, body: DecideOvertimeInput): Observable<ApiResponse<OvertimeClaim>> {
    return this.api.post<OvertimeClaim>(`/hrms/overtime/${id}`, body);
  }
  cancelOvertime(id: string): Observable<ApiResponse<OvertimeClaim>> {
    return this.api.delete<OvertimeClaim>(`/hrms/overtime/${id}`);
  }

  /* --------------------------- overtime types --------------------------- */

  overtimeTypes(includeInactive = false): Observable<ApiResponse<{ items: OvertimeType[] }>> {
    return this.api.get<{ items: OvertimeType[] }>('/hrms/overtime-types', { includeInactive });
  }
  createOvertimeType(body: OvertimeTypeInput): Observable<ApiResponse<OvertimeType>> {
    return this.api.post<OvertimeType>('/hrms/overtime-types', body);
  }
  updateOvertimeType(id: string, body: OvertimeTypeInput): Observable<ApiResponse<OvertimeType>> {
    return this.api.patch<OvertimeType>(`/hrms/overtime-types/${id}`, body);
  }
}
