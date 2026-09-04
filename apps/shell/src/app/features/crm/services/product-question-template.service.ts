import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  CreateProductQuestionTemplateInput,
  Paginated,
  ProductQuestionTemplateListQuery,
  UpdateProductQuestionTemplateInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { ProductQuestionTemplate } from '../models/product-requirement.models';

@Injectable({ providedIn: 'root' })
export class ProductQuestionTemplateService {
  private readonly api = inject(ApiService);

  list(filters: Partial<ProductQuestionTemplateListQuery>): Observable<ApiResponse<Paginated<ProductQuestionTemplate>>> {
    return this.api.get<Paginated<ProductQuestionTemplate>>('/crm/question-templates', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<ProductQuestionTemplate>> {
    return this.api.get<ProductQuestionTemplate>(`/crm/question-templates/${id}`);
  }
  create(body: CreateProductQuestionTemplateInput): Observable<ApiResponse<ProductQuestionTemplate>> {
    return this.api.post<ProductQuestionTemplate>('/crm/question-templates', body);
  }
  update(id: string, body: UpdateProductQuestionTemplateInput): Observable<ApiResponse<ProductQuestionTemplate>> {
    return this.api.patch<ProductQuestionTemplate>(`/crm/question-templates/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/crm/question-templates/${id}`);
  }
}
