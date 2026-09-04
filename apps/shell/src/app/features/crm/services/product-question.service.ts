import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, CreateProductQuestionInput, UpdateProductQuestionInput } from '@pon/shared';

import { ApiService } from '../../../core/api/api.service';
import type { ProductQuestion } from '../models/product-requirement.models';

/**
 * Two parents share this same question CRUD: a Product (Purchase's inline
 * "Essential Questions" — no template concept in that UI, the backend
 * transparently resolves/creates the product's default template) and a
 * Question Template (the CRM Question Templates screen, explicit either
 * tier). Both ultimately write the same `product_questions` rows.
 */
@Injectable({ providedIn: 'root' })
export class ProductQuestionService {
  private readonly api = inject(ApiService);

  list(productId: string): Observable<ApiResponse<ProductQuestion[]>> {
    return this.api.get<ProductQuestion[]>(`/purchase/products/${productId}/questions`);
  }
  create(productId: string, body: CreateProductQuestionInput): Observable<ApiResponse<ProductQuestion>> {
    return this.api.post<ProductQuestion>(`/purchase/products/${productId}/questions`, body);
  }
  update(productId: string, questionId: string, body: UpdateProductQuestionInput): Observable<ApiResponse<ProductQuestion>> {
    return this.api.patch<ProductQuestion>(`/purchase/products/${productId}/questions/${questionId}`, body);
  }
  delete(productId: string, questionId: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/purchase/products/${productId}/questions/${questionId}`);
  }

  listByTemplate(templateId: string): Observable<ApiResponse<ProductQuestion[]>> {
    return this.api.get<ProductQuestion[]>(`/crm/question-templates/${templateId}/questions`);
  }
  createForTemplate(templateId: string, body: CreateProductQuestionInput): Observable<ApiResponse<ProductQuestion>> {
    return this.api.post<ProductQuestion>(`/crm/question-templates/${templateId}/questions`, body);
  }
  updateForTemplate(templateId: string, questionId: string, body: UpdateProductQuestionInput): Observable<ApiResponse<ProductQuestion>> {
    return this.api.patch<ProductQuestion>(`/crm/question-templates/${templateId}/questions/${questionId}`, body);
  }
  deleteForTemplate(templateId: string, questionId: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/crm/question-templates/${templateId}/questions/${questionId}`);
  }
}
