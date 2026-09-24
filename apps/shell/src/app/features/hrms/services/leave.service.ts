import { Injectable, inject } from '@angular/core';
import type {
  AdjustLeaveBalanceInput,
  ApiResponse,
  CreateLeaveRequestInput,
  DecideLeaveInput,
  LeaveListQuery,
  LeavePolicyInput,
  LeaveTypeInput,
  RunAccrualInput,
  RunCarryForwardInput,
} from '@pon/shared';
import type { Observable } from 'rxjs';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { Paged } from '../models/request.models';
import type {
  AccrualRun,
  CarryForwardRun,
  LeaveBalance,
  LeaveLedgerRow,
  LeavePolicy,
  LeavePreview,
  LeaveRequest,
  LeaveType,
} from '../models/leave.models';

/** Leave types, balances and requests (§32–34). */
@Injectable({ providedIn: 'root' })
export class LeaveService {
  private readonly api = inject(ApiService);

  /* ------------------------------- types ------------------------------- */

  types(includeInactive = false): Observable<ApiResponse<{ items: LeaveType[] }>> {
    return this.api.get<{ items: LeaveType[] }>('/hrms/leave-types', { includeInactive });
  }
  createType(body: LeaveTypeInput): Observable<ApiResponse<LeaveType>> {
    return this.api.post<LeaveType>('/hrms/leave-types', body);
  }
  updateType(id: string, body: LeaveTypeInput): Observable<ApiResponse<LeaveType>> {
    return this.api.patch<LeaveType>(`/hrms/leave-types/${id}`, body);
  }

  /* ------------------------------ policies ----------------------------- */

  policies(): Observable<ApiResponse<{ items: LeavePolicy[] }>> {
    return this.api.get<{ items: LeavePolicy[] }>('/hrms/leave-policies');
  }
  createPolicy(body: LeavePolicyInput): Observable<ApiResponse<LeavePolicy>> {
    return this.api.post<LeavePolicy>('/hrms/leave-policies', body);
  }
  updatePolicy(id: string, body: LeavePolicyInput): Observable<ApiResponse<LeavePolicy>> {
    return this.api.patch<LeavePolicy>(`/hrms/leave-policies/${id}`, body);
  }
  deletePolicy(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/hrms/leave-policies/${id}`);
  }
  /** Which leave types an employee may apply for, given their assigned policy. */
  applicableTypesFor(employeeId: string): Observable<ApiResponse<{ items: LeaveType[] }>> {
    return this.api.get<{ items: LeaveType[] }>('/hrms/leave-policies/applicable-types', { employeeId });
  }

  /* ------------------------------ requests ----------------------------- */

  requests(query: Partial<LeaveListQuery> = {}): Observable<ApiResponse<Paged<LeaveRequest>>> {
    return this.api.get<Paged<LeaveRequest>>('/hrms/leave', query as ApiQueryParams);
  }

  /**
   * What a request would cost and which rules it would break.
   *
   * The server works this out, not the form — the sandwich rule, the holiday
   * calendar and the shift's weekly offs all live server-side, and a second
   * implementation in the browser would eventually disagree with the first.
   */
  preview(body: CreateLeaveRequestInput): Observable<ApiResponse<LeavePreview>> {
    return this.api.post<LeavePreview>('/hrms/leave/preview', body);
  }

  apply(body: CreateLeaveRequestInput): Observable<ApiResponse<LeaveRequest>> {
    return this.api.post<LeaveRequest>('/hrms/leave', body);
  }
  decide(id: string, body: DecideLeaveInput): Observable<ApiResponse<LeaveRequest & { daysApplied: number }>> {
    return this.api.post<LeaveRequest & { daysApplied: number }>(`/hrms/leave/${id}`, body);
  }
  cancel(id: string): Observable<ApiResponse<LeaveRequest>> {
    return this.api.delete<LeaveRequest>(`/hrms/leave/${id}`);
  }

  /* ------------------------------ balances ----------------------------- */

  balances(params: { employeeId?: string; year?: number } = {}): Observable<ApiResponse<{ year: number; items: LeaveBalance[] }>> {
    return this.api.get<{ year: number; items: LeaveBalance[] }>('/hrms/leave-balances', params as ApiQueryParams);
  }
  /** Every movement of one employee's balances — what explains the figure. */
  ledger(employeeId: string, year: number): Observable<ApiResponse<{ items: LeaveLedgerRow[] }>> {
    return this.api.get<{ items: LeaveLedgerRow[] }>('/hrms/leave-balances/ledger', { employeeId, year });
  }
  adjust(body: AdjustLeaveBalanceInput): Observable<ApiResponse<{ available: number }>> {
    return this.api.post<{ available: number }>('/hrms/leave-balances/adjust', body);
  }

  /* ------------------------------ accrual ------------------------------ */

  accrualRuns(): Observable<ApiResponse<{ items: AccrualRun[] }>> {
    return this.api.get<{ items: AccrualRun[] }>('/hrms/leave-accrual');
  }
  runAccrual(body: RunAccrualInput): Observable<ApiResponse<AccrualRun>> {
    return this.api.post<AccrualRun>('/hrms/leave-accrual', body);
  }

  /* --------------------------- carry-forward ---------------------------- */

  carryForwardRuns(): Observable<ApiResponse<{ items: CarryForwardRun[] }>> {
    return this.api.get<{ items: CarryForwardRun[] }>('/hrms/leave-carry-forward');
  }
  runCarryForward(body: RunCarryForwardInput): Observable<ApiResponse<CarryForwardRun>> {
    return this.api.post<CarryForwardRun>('/hrms/leave-carry-forward', body);
  }
}
