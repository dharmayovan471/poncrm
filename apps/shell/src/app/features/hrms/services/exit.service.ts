import { Injectable, inject } from '@angular/core';
import type {
  AddClearanceItemInput,
  ApiResponse,
  ApproveFnfInput,
  ComputeFnfInput,
  CreateExitInput,
  DecideClearanceInput,
  ExitListQuery,
  UpdateExitInput,
} from '@pon/shared';
import type { Observable } from 'rxjs';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { ClearanceItem, ComputedSettlement, EmployeeExit, ExitDetail, Settlement, SettlementDetail } from '../models/exit.models';
import type { Paged } from '../models/request.models';

/**
 * Exits and full-and-final settlements (§42–44).
 *
 * The settlement is computed on demand and frozen on approval. Recomputing is
 * a rebuild, not a patch, so a clearance decision can take a line away again.
 */
@Injectable({ providedIn: 'root' })
export class HrExitService {
  private readonly api = inject(ApiService);

  exits(query: Partial<ExitListQuery> = {}): Observable<ApiResponse<Paged<EmployeeExit>>> {
    return this.api.get<Paged<EmployeeExit>>('/hrms/exits', query as ApiQueryParams);
  }
  exit(id: string): Observable<ApiResponse<ExitDetail>> {
    return this.api.get<ExitDetail>(`/hrms/exits/${id}`);
  }
  createExit(body: CreateExitInput): Observable<ApiResponse<EmployeeExit>> {
    return this.api.post<EmployeeExit>('/hrms/exits', body);
  }
  updateExit(id: string, body: UpdateExitInput): Observable<ApiResponse<EmployeeExit>> {
    return this.api.patch<EmployeeExit>(`/hrms/exits/${id}`, body);
  }
  cancelExit(id: string): Observable<ApiResponse<EmployeeExit>> {
    return this.api.delete<EmployeeExit>(`/hrms/exits/${id}`);
  }

  /* ------------------------------ clearance ----------------------------- */

  addClearanceItem(exitId: string, body: AddClearanceItemInput): Observable<ApiResponse<ClearanceItem>> {
    return this.api.post<ClearanceItem>(`/hrms/exits/${exitId}/clearance`, body);
  }
  decideClearance(exitId: string, itemId: string, body: DecideClearanceInput): Observable<ApiResponse<{ itemId: string; allCleared: boolean }>> {
    return this.api.patch<{ itemId: string; allCleared: boolean }>(`/hrms/exits/${exitId}/clearance/${itemId}`, body);
  }

  /* ----------------------------- settlement ----------------------------- */

  /** Rebuilds the settlement from scratch. Only a draft can be recomputed. */
  computeSettlement(exitId: string, body: ComputeFnfInput): Observable<ApiResponse<ComputedSettlement>> {
    return this.api.post<ComputedSettlement>(`/hrms/exits/${exitId}/settlement`, body);
  }
  settlement(id: string): Observable<ApiResponse<SettlementDetail>> {
    return this.api.get<SettlementDetail>(`/hrms/settlements/${id}`);
  }
  approveSettlement(id: string, body: ApproveFnfInput): Observable<ApiResponse<Settlement>> {
    return this.api.post<Settlement>(`/hrms/settlements/${id}/approve`, body);
  }
  reopenSettlement(id: string): Observable<ApiResponse<Settlement>> {
    return this.api.post<Settlement>(`/hrms/settlements/${id}/reopen`);
  }
  /** Closes out the loans, the claims, the exit and the employee record. There is no way back. */
  paySettlement(id: string): Observable<ApiResponse<Settlement & { exitedStatusApplied: boolean }>> {
    return this.api.post<Settlement & { exitedStatusApplied: boolean }>(`/hrms/settlements/${id}/pay`);
  }
}
