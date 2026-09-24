import { Injectable, inject } from '@angular/core';
import type {
  ApiResponse,
  CreateLoanInput,
  CreateReimbursementInput,
  DecideLoanInput,
  DecideReimbursementInput,
  DisburseLoanInput,
  LoanListQuery,
  PreviewLoanInput,
  RecordRepaymentInput,
  ReimbursementListQuery,
} from '@pon/shared';
import type { Observable } from 'rxjs';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { EmployeeLoan, LoanDetail, LoanSchedule, ReimbursementClaim } from '../models/loan.models';
import type { Paged } from '../models/request.models';

/**
 * Loans, advances and reimbursements (§40–41).
 *
 * A loan is raised, approved, then disbursed — and only a disbursed loan is
 * recovered by payroll, because taking instalments for money nobody has handed
 * over would be its own kind of wrong.
 */
@Injectable({ providedIn: 'root' })
export class HrLoanService {
  private readonly api = inject(ApiService);

  /* -------------------------------- loans ------------------------------- */

  loans(query: Partial<LoanListQuery> = {}): Observable<ApiResponse<Paged<EmployeeLoan>>> {
    return this.api.get<Paged<EmployeeLoan>>('/hrms/loans', query as ApiQueryParams);
  }
  loan(id: string): Observable<ApiResponse<LoanDetail>> {
    return this.api.get<LoanDetail>(`/hrms/loans/${id}`);
  }

  /** The instalment and the full schedule, worked out server-side. */
  previewSchedule(body: PreviewLoanInput): Observable<ApiResponse<LoanSchedule>> {
    return this.api.post<LoanSchedule>('/hrms/loans/preview', body);
  }

  createLoan(body: CreateLoanInput): Observable<ApiResponse<EmployeeLoan & { schedule: LoanSchedule }>> {
    return this.api.post<EmployeeLoan & { schedule: LoanSchedule }>('/hrms/loans', body);
  }
  decideLoan(id: string, body: DecideLoanInput): Observable<ApiResponse<EmployeeLoan>> {
    return this.api.post<EmployeeLoan>(`/hrms/loans/${id}/decide`, body);
  }
  disburse(id: string, body: DisburseLoanInput): Observable<ApiResponse<EmployeeLoan>> {
    return this.api.post<EmployeeLoan>(`/hrms/loans/${id}/disburse`, body);
  }
  /** A repayment outside payroll — a lump sum, a settlement, or a write-off. */
  recordRepayment(id: string, body: RecordRepaymentInput): Observable<ApiResponse<{ outstandingPrincipal: number; closed: boolean }>> {
    return this.api.post<{ outstandingPrincipal: number; closed: boolean }>(`/hrms/loans/${id}/repayments`, body);
  }

  /* ---------------------------- reimbursements -------------------------- */

  reimbursements(query: Partial<ReimbursementListQuery> = {}): Observable<ApiResponse<Paged<ReimbursementClaim>>> {
    return this.api.get<Paged<ReimbursementClaim>>('/hrms/reimbursements', query as ApiQueryParams);
  }
  createReimbursement(body: CreateReimbursementInput): Observable<ApiResponse<ReimbursementClaim>> {
    return this.api.post<ReimbursementClaim>('/hrms/reimbursements', body);
  }
  decideReimbursement(id: string, body: DecideReimbursementInput): Observable<ApiResponse<ReimbursementClaim>> {
    return this.api.post<ReimbursementClaim>(`/hrms/reimbursements/${id}`, body);
  }
  cancelReimbursement(id: string): Observable<ApiResponse<ReimbursementClaim>> {
    return this.api.delete<ReimbursementClaim>(`/hrms/reimbursements/${id}`);
  }
}
