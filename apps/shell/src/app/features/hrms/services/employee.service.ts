import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  BulkUpdateEmployeeInput,
  CreateEmployeeBankAccountInput,
  CreateEmployeeEmergencyContactInput,
  CreateEmployeeInput,
  EmployeeListQuery,
  Paginated,
  UpdateEmployeeBankAccountInput,
  UpdateEmployeeEmergencyContactInput,
  UpdateEmployeeInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type {
  Employee,
  EmployeeBankAccount,
  EmployeeDocument,
  EmployeeEmergencyContact,
  EmployeeHistoryEntry,
  OnboardingProgress,
} from '../models/employee.models';

@Injectable({ providedIn: 'root' })
export class EmployeeService {
  private readonly api = inject(ApiService);

  list(filters: Partial<EmployeeListQuery>): Observable<ApiResponse<Paginated<Employee>>> {
    return this.api.get<Paginated<Employee>>('/hrms/employees', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<Employee>> {
    return this.api.get<Employee>(`/hrms/employees/${id}`);
  }
  create(body: CreateEmployeeInput): Observable<ApiResponse<Employee>> {
    return this.api.post<Employee>('/hrms/employees', body);
  }
  update(id: string, body: UpdateEmployeeInput): Observable<ApiResponse<Employee>> {
    return this.api.patch<Employee>(`/hrms/employees/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/hrms/employees/${id}`);
  }

  /** The Employee Register's bulk-action bar (Assign Department / Assign Manager / Change Status) — one call, applied to every selected id. */
  bulkUpdate(body: BulkUpdateEmployeeInput): Observable<ApiResponse<EmployeeBulkUpdateResult>> {
    return this.api.patch<EmployeeBulkUpdateResult>('/hrms/employees/bulk', body);
  }

  /** Same-origin, cookie-authenticated CSV download URL for the given filters — use with a real `<a>`, not fetch+blob. `ids` scopes the export to a bulk-bar selection instead of everything matching the filters. */
  exportUrl(filters: Partial<EmployeeListQuery>, ids?: string[]): string {
    const params: ApiQueryParams = { ...(filters as ApiQueryParams) };
    if (ids && ids.length > 0) params['ids'] = ids.join(',');
    return `${this.api.toApiPath('/hrms/employees/export')}${this.api.toQueryString(params)}`;
  }

  onboarding(id: string): Observable<ApiResponse<OnboardingProgress>> {
    return this.api.get<OnboardingProgress>(`/hrms/employees/${id}/onboarding`);
  }
  activate(id: string): Observable<ApiResponse<Employee>> {
    return this.api.post<Employee>(`/hrms/employees/${id}/onboarding`);
  }

  history(id: string): Observable<ApiResponse<EmployeeHistoryEntry[]>> {
    return this.api.get<EmployeeHistoryEntry[]>(`/hrms/employees/${id}/history`);
  }

  bankAccounts(id: string, reveal = false): Observable<ApiResponse<EmployeeBankAccount[]>> {
    return this.api.get<EmployeeBankAccount[]>(`/hrms/employees/${id}/bank-accounts`, reveal ? { reveal: true } : undefined);
  }
  addBankAccount(id: string, body: CreateEmployeeBankAccountInput): Observable<ApiResponse<EmployeeBankAccount>> {
    return this.api.post<EmployeeBankAccount>(`/hrms/employees/${id}/bank-accounts`, body);
  }
  updateBankAccount(id: string, bankId: string, body: UpdateEmployeeBankAccountInput): Observable<ApiResponse<EmployeeBankAccount>> {
    return this.api.patch<EmployeeBankAccount>(`/hrms/employees/${id}/bank-accounts/${bankId}`, body);
  }
  deleteBankAccount(id: string, bankId: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/hrms/employees/${id}/bank-accounts/${bankId}`);
  }

  emergencyContacts(id: string): Observable<ApiResponse<EmployeeEmergencyContact[]>> {
    return this.api.get<EmployeeEmergencyContact[]>(`/hrms/employees/${id}/emergency-contacts`);
  }
  addEmergencyContact(id: string, body: CreateEmployeeEmergencyContactInput): Observable<ApiResponse<EmployeeEmergencyContact>> {
    return this.api.post<EmployeeEmergencyContact>(`/hrms/employees/${id}/emergency-contacts`, body);
  }
  updateEmergencyContact(id: string, contactId: string, body: UpdateEmployeeEmergencyContactInput): Observable<ApiResponse<EmployeeEmergencyContact>> {
    return this.api.patch<EmployeeEmergencyContact>(`/hrms/employees/${id}/emergency-contacts/${contactId}`, body);
  }
  deleteEmergencyContact(id: string, contactId: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/hrms/employees/${id}/emergency-contacts/${contactId}`);
  }

  documents(id: string): Observable<ApiResponse<EmployeeDocument[]>> {
    return this.api.get<EmployeeDocument[]>(`/hrms/employees/${id}/documents`);
  }
  uploadDocument(id: string, file: File, meta: { documentTypeId?: string; issueDate?: string; expiryDate?: string }): Observable<ApiResponse<EmployeeDocument>> {
    const formData = new FormData();
    formData.append('file', file);
    if (meta.documentTypeId) formData.append('documentTypeId', meta.documentTypeId);
    if (meta.issueDate) formData.append('issueDate', meta.issueDate);
    if (meta.expiryDate) formData.append('expiryDate', meta.expiryDate);
    return this.api.post<EmployeeDocument>(`/hrms/employees/${id}/documents`, formData);
  }
  verifyDocument(id: string, docId: string, verificationStatus: 'VERIFIED' | 'REJECTED'): Observable<ApiResponse<EmployeeDocument>> {
    return this.api.patch<EmployeeDocument>(`/hrms/employees/${id}/documents/${docId}`, { verificationStatus });
  }
  documentDownloadUrl(id: string, docId: string): string {
    return this.api.toApiPath(`/hrms/employees/${id}/documents/${docId}/download`);
  }
  deleteDocument(id: string, docId: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/hrms/employees/${id}/documents/${docId}`);
  }
}

export interface EmployeeBulkUpdateResult {
  updated: number;
  failed: number;
  results: Array<{ id: string; success: boolean; employee?: Employee; message?: string }>;
}
