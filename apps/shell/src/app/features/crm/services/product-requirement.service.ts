import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, CreateProductRequirementInput, SaveAnswersInput, SetFeasibilityInput, UpdateProductRequirementInput } from '@pon/shared';

import { ApiService } from '../../../core/api/api.service';
import type { AnswerValue, ProductQuestion, ProductRequirement, ProductRequirementAnswer } from '../models/product-requirement.models';

@Injectable({ providedIn: 'root' })
export class ProductRequirementService {
  private readonly api = inject(ApiService);

  listForLead(leadId: string): Observable<ApiResponse<ProductRequirement[]>> {
    return this.api.get<ProductRequirement[]>(`/tenant/leads/${leadId}/product-requirements`);
  }
  listForOpportunity(opportunityId: string): Observable<ApiResponse<ProductRequirement[]>> {
    return this.api.get<ProductRequirement[]>(`/crm/opportunities/${opportunityId}/product-requirements`);
  }
  createForLead(leadId: string, body: Omit<CreateProductRequirementInput, 'leadId' | 'opportunityId'>): Observable<ApiResponse<ProductRequirement>> {
    return this.api.post<ProductRequirement>(`/tenant/leads/${leadId}/product-requirements`, body);
  }
  createForOpportunity(opportunityId: string, body: Omit<CreateProductRequirementInput, 'leadId' | 'opportunityId'>): Observable<ApiResponse<ProductRequirement>> {
    return this.api.post<ProductRequirement>(`/crm/opportunities/${opportunityId}/product-requirements`, body);
  }
  update(id: string, body: UpdateProductRequirementInput): Observable<ApiResponse<ProductRequirement>> {
    return this.api.patch<ProductRequirement>(`/tenant/product-requirements/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/tenant/product-requirements/${id}`);
  }
  listQuestions(id: string): Observable<ApiResponse<ProductQuestion[]>> {
    return this.api.get<ProductQuestion[]>(`/tenant/product-requirements/${id}/questions`);
  }
  /** Previews a line's questionnaire from a bare productTypeId/productId — for staged (not-yet-created) product lines, e.g. during Lead creation. */
  previewQuestions(selection: { productTypeId?: string; productId?: string }): Observable<ApiResponse<ProductQuestion[]>> {
    return this.api.get<ProductQuestion[]>('/tenant/product-requirements/questions-preview', selection as Record<string, string>);
  }
  listAnswers(id: string): Observable<ApiResponse<ProductRequirementAnswer[]>> {
    return this.api.get<ProductRequirementAnswer[]>(`/tenant/product-requirements/${id}/answers`);
  }
  saveAnswers(id: string, answers: Array<{ questionId: string; value: AnswerValue }>): Observable<ApiResponse<ProductRequirementAnswer[]>> {
    const body: SaveAnswersInput = { answers };
    return this.api.put<ProductRequirementAnswer[]>(`/tenant/product-requirements/${id}/answers`, body);
  }
  setFeasibility(id: string, body: SetFeasibilityInput): Observable<ApiResponse<ProductRequirement>> {
    return this.api.post<ProductRequirement>(`/tenant/product-requirements/${id}/feasibility`, body);
  }
}
