import { Injectable, inject } from '@angular/core';
import type {
  ApiResponse,
  CreateStatutoryFormApplicabilityInput,
  CreateStatutoryRateInput,
  Paginated,
  UpdatePayrollSettingsInput,
  UpdateStatutoryFormApplicabilityInput,
  UpdateStatutorySettingsInput,
} from '@pon/shared';
import type { Observable } from 'rxjs';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type {
  CalculateResult,
  PayrollRun,
  PayrollRunDetail,
  PayrollSettings,
  PayslipDetail,
  StatutoryFormApplicability,
  StatutoryRate,
  StatutorySettings,
} from '../models/payroll.models';

/**
 * Payroll runs, payslips and the statutory configuration behind them (§31, §35–38).
 *
 * The run moves through a one-way ladder — calculate, approve, pay — with two
 * recorded reversals: recalculating before approval, and reopening an approved
 * run. Nothing comes back from paid.
 */
@Injectable({ providedIn: 'root' })
export class PayrollService {
  private readonly api = inject(ApiService);

  /* -------------------------------- runs -------------------------------- */

  runs(): Observable<ApiResponse<{ items: PayrollRun[] }>> {
    return this.api.get<{ items: PayrollRun[] }>('/hrms/payroll-runs');
  }
  run(id: string): Observable<ApiResponse<PayrollRunDetail>> {
    return this.api.get<PayrollRunDetail>(`/hrms/payroll-runs/${id}`);
  }
  createRun(year: number, month: number): Observable<ApiResponse<PayrollRun>> {
    return this.api.post<PayrollRun>('/hrms/payroll-runs', { year, month });
  }

  /** Safe to repeat while unapproved; payslips are rebuilt from scratch. */
  calculate(id: string): Observable<ApiResponse<CalculateResult>> {
    return this.api.post<CalculateResult>(`/hrms/payroll-runs/${id}/calculate`, {});
  }
  approve(id: string, remarks: string | null): Observable<ApiResponse<PayrollRun>> {
    return this.api.post<PayrollRun>(`/hrms/payroll-runs/${id}/approve`, { remarks });
  }
  /** Reopens an approved run so it can be recalculated. Impossible once paid. */
  reopen(id: string): Observable<ApiResponse<PayrollRun>> {
    return this.api.delete<PayrollRun>(`/hrms/payroll-runs/${id}/approve`);
  }
  markPaid(id: string): Observable<ApiResponse<PayrollRun>> {
    return this.api.post<PayrollRun>(`/hrms/payroll-runs/${id}/pay`, {});
  }
  /** Publishes approved payslips to ESS without marking the run financially paid — that's a separate, later step via markPaid. */
  publish(id: string): Observable<ApiResponse<{ publishedCount: number }>> {
    return this.api.post<{ publishedCount: number }>(`/hrms/payroll-runs/${id}/publish`, {});
  }
  cancelRun(id: string): Observable<ApiResponse<PayrollRun>> {
    return this.api.delete<PayrollRun>(`/hrms/payroll-runs/${id}`);
  }

  /* ------------------------------ payslips ------------------------------ */

  payslip(id: string): Observable<ApiResponse<PayslipDetail>> {
    return this.api.get<PayslipDetail>(`/hrms/payslips/${id}`);
  }

  /* ------------------------------ settings ------------------------------ */

  settings(): Observable<ApiResponse<PayrollSettings>> {
    return this.api.get<PayrollSettings>('/hrms/payroll-settings');
  }
  updateSettings(body: UpdatePayrollSettingsInput): Observable<ApiResponse<PayrollSettings>> {
    return this.api.patch<PayrollSettings>('/hrms/payroll-settings', body);
  }

  /* ------------------------------ statutory ----------------------------- */

  statutorySettings(): Observable<ApiResponse<StatutorySettings>> {
    return this.api.get<StatutorySettings>('/hrms/statutory');
  }
  updateStatutorySettings(body: UpdateStatutorySettingsInput): Observable<ApiResponse<StatutorySettings>> {
    return this.api.patch<StatutorySettings>('/hrms/statutory', body);
  }
  rates(): Observable<ApiResponse<{ items: StatutoryRate[] }>> {
    return this.api.get<{ items: StatutoryRate[] }>('/hrms/statutory/rates');
  }
  /** There is no update: a change is a new rate from a new effective date. */
  createRate(body: CreateStatutoryRateInput): Observable<ApiResponse<StatutoryRate>> {
    return this.api.post<StatutoryRate>('/hrms/statutory/rates', body);
  }

  /* ------------------------ statutory form applicability ------------------------ */

  statutoryForms(filters: ApiQueryParams = {}): Observable<ApiResponse<Paginated<StatutoryFormApplicability>>> {
    return this.api.get<Paginated<StatutoryFormApplicability>>('/hrms/statutory/forms', filters);
  }
  /** Every form currently in force — powers `/hrms/reports/statutory`. */
  applicableStatutoryForms(): Observable<ApiResponse<{ items: StatutoryFormApplicability[] }>> {
    return this.api.get<{ items: StatutoryFormApplicability[] }>('/hrms/statutory/forms-applicable');
  }
  createStatutoryForm(body: CreateStatutoryFormApplicabilityInput): Observable<ApiResponse<StatutoryFormApplicability>> {
    return this.api.post<StatutoryFormApplicability>('/hrms/statutory/forms', body);
  }
  updateStatutoryForm(id: string, body: UpdateStatutoryFormApplicabilityInput): Observable<ApiResponse<StatutoryFormApplicability>> {
    return this.api.patch<StatutoryFormApplicability>(`/hrms/statutory/forms/${id}`, body);
  }
  deleteStatutoryForm(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/hrms/statutory/forms/${id}`);
  }
}
