import { Injectable, inject } from '@angular/core';
import type { ApiResponse, ApplySelfLeaveInput, RaiseSelfClaimInput } from '@pon/shared';
import type { Observable } from 'rxjs';

import { ApiService } from '../../../core/api/api.service';
import type { LeavePreview } from '../models/leave.models';
import type {
  SelfAttendance,
  SelfLeave,
  SelfLeaveRequest,
  SelfLeaveType,
  SelfMoney,
  SelfPayslip,
  SelfPayslipDetail,
  SelfProfile,
  SelfRequests,
  SelfShift,
} from '../models/self-service.models';

/**
 * Employee self-service (§45).
 *
 * Nothing here takes an employee id: the server resolves the employee from the
 * session, so these calls can only ever be about the signed-in person. That is
 * deliberate — it is what makes "an employee must never see another employee's
 * payslip" a property of the shape of the API rather than of remembering a
 * check.
 */
@Injectable({ providedIn: 'root' })
export class SelfServiceService {
  private readonly api = inject(ApiService);

  profile(): Observable<ApiResponse<SelfProfile>> {
    return this.api.get<SelfProfile>('/hrms/me');
  }

  /** Today's roster row. Null before a roster has been generated for today. */
  shift(): Observable<ApiResponse<SelfShift | null>> {
    return this.api.get<SelfShift | null>('/hrms/me/shift');
  }

  attendance(year: number, month: number): Observable<ApiResponse<SelfAttendance>> {
    return this.api.get<SelfAttendance>('/hrms/me/attendance', { year, month });
  }

  payslips(): Observable<ApiResponse<SelfPayslip[]>> {
    return this.api.get<SelfPayslip[]>('/hrms/me/payslips');
  }
  payslip(id: string): Observable<ApiResponse<SelfPayslipDetail>> {
    return this.api.get<SelfPayslipDetail>(`/hrms/me/payslips/${id}`);
  }

  /* -------------------------------- leave ------------------------------- */

  leave(year: number): Observable<ApiResponse<SelfLeave>> {
    return this.api.get<SelfLeave>('/hrms/me/leave', { year });
  }
  leaveTypes(): Observable<ApiResponse<SelfLeaveType[]>> {
    return this.api.get<SelfLeaveType[]>('/hrms/me/leave-types');
  }
  /** What a request would cost, before committing to it. */
  previewLeave(body: ApplySelfLeaveInput): Observable<ApiResponse<LeavePreview>> {
    return this.api.post<LeavePreview>('/hrms/me/leave/preview', body);
  }
  applyLeave(body: ApplySelfLeaveInput): Observable<ApiResponse<SelfLeaveRequest>> {
    return this.api.post<SelfLeaveRequest>('/hrms/me/leave', body);
  }
  withdrawLeave(id: string): Observable<ApiResponse<SelfLeaveRequest>> {
    return this.api.delete<SelfLeaveRequest>(`/hrms/me/leave/${id}`);
  }

  /* ------------------------------ requests ------------------------------ */

  requests(year: number): Observable<ApiResponse<SelfRequests>> {
    return this.api.get<SelfRequests>('/hrms/me/requests', { year });
  }

  /* -------------------------------- money ------------------------------- */

  money(): Observable<ApiResponse<SelfMoney>> {
    return this.api.get<SelfMoney>('/hrms/me/money');
  }
  raiseClaim(body: RaiseSelfClaimInput): Observable<ApiResponse<{ id: string; documentNumber: string }>> {
    return this.api.post<{ id: string; documentNumber: string }>('/hrms/me/claims', body);
  }
  withdrawClaim(id: string): Observable<ApiResponse<{ id: string; documentNumber: string }>> {
    return this.api.delete<{ id: string; documentNumber: string }>(`/hrms/me/claims/${id}`);
  }
}
