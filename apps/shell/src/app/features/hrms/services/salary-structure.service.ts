import { Injectable, inject } from '@angular/core';
import type { CreateSalaryStructureInput, ApiResponse, Paginated } from '@pon/shared';
import type { Observable } from 'rxjs';

import { ApiService } from '../../../core/api/api.service';
import type {
  SalaryComponent,
  SalaryHistory,
  SalaryStructure,
  SalaryStructureDetail,
  StructureLineDraft,
  StructurePreview,
} from '../models/salary.models';

@Injectable({ providedIn: 'root' })
export class SalaryStructureService {
  private readonly api = inject(ApiService);

  /** The component master, used to populate the structure editor's picker. */
  components(): Observable<ApiResponse<Paginated<SalaryComponent>>> {
    return this.api.get<Paginated<SalaryComponent>>('/hrms/salary-components', { pageSize: 100, isActive: true });
  }

  history(employeeId: string): Observable<ApiResponse<SalaryHistory>> {
    return this.api.get<SalaryHistory>(`/hrms/employees/${employeeId}/salary-structures`);
  }

  get(id: string): Observable<ApiResponse<SalaryStructureDetail>> {
    return this.api.get<SalaryStructureDetail>(`/hrms/salary-structures/${id}`);
  }

  /**
   * Resolves percentages and totals without saving. The form never does this
   * arithmetic itself — the figure shown has to be the figure that gets stored.
   */
  preview(items: StructureLineDraft[]): Observable<ApiResponse<StructurePreview>> {
    return this.api.post<StructurePreview>('/hrms/salary-structures/preview', { items });
  }

  /** There is no update: a change of pay creates a new structure (§21). */
  create(body: CreateSalaryStructureInput): Observable<ApiResponse<SalaryStructure>> {
    return this.api.post<SalaryStructure>('/hrms/salary-structures', body);
  }
}
