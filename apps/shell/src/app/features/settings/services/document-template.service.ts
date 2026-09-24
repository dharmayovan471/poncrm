import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  CreateDocumentTemplateInput,
  DocumentTemplateListQuery,
  Paginated,
  TemplateDefinition,
  TemplateDocumentType,
  UpdateDocumentTemplateInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type {
  DocumentTemplateDetail,
  DocumentTemplateListItem,
  DocumentTemplateVersion,
  SelectableTemplate,
  TemplateRenderResult,
} from '../models/document-template.models';

const BASE = '/administration/document-templates';

@Injectable({ providedIn: 'root' })
export class DocumentTemplateService {
  private readonly api = inject(ApiService);

  list(filters: Partial<DocumentTemplateListQuery> = {}): Observable<ApiResponse<Paginated<DocumentTemplateListItem>>> {
    return this.api.get<Paginated<DocumentTemplateListItem>>(BASE, filters as ApiQueryParams);
  }

  get(id: string): Observable<ApiResponse<DocumentTemplateDetail>> {
    return this.api.get<DocumentTemplateDetail>(`${BASE}/${id}`);
  }

  create(input: CreateDocumentTemplateInput): Observable<ApiResponse<DocumentTemplateListItem>> {
    return this.api.post<DocumentTemplateListItem>(BASE, input);
  }

  update(id: string, input: UpdateDocumentTemplateInput): Observable<ApiResponse<DocumentTemplateListItem>> {
    return this.api.patch<DocumentTemplateListItem>(`${BASE}/${id}`, input);
  }

  /** Saves the working draft. Published versions are never rewritten. */
  saveDraft(id: string, definition: TemplateDefinition, changeNote?: string | null): Observable<ApiResponse<DocumentTemplateVersion>> {
    return this.api.put<DocumentTemplateVersion>(`${BASE}/${id}`, { definition, changeNote: changeNote ?? null });
  }

  /** Freezes the draft as the next numbered version. */
  publish(id: string, changeNote?: string | null): Observable<ApiResponse<DocumentTemplateVersion>> {
    return this.api.post<DocumentTemplateVersion>(`${BASE}/${id}/publish`, { changeNote: changeNote ?? null });
  }

  setDefault(id: string): Observable<ApiResponse<DocumentTemplateListItem>> {
    return this.api.post<DocumentTemplateListItem>(`${BASE}/${id}/default`);
  }

  /** Renders a real document through this template, for the designer's preview (spec §22). */
  render(params: {
    documentType: TemplateDocumentType;
    documentId: string;
    templateId?: string;
    versionId?: string;
    useDraft?: boolean;
  }): Observable<ApiResponse<TemplateRenderResult>> {
    return this.api.get<TemplateRenderResult>(`${BASE}/render`, params as ApiQueryParams);
  }

  /** Published templates a user may print this document type with. */
  selectable(documentType: TemplateDocumentType): Observable<ApiResponse<SelectableTemplate[]>> {
    return this.api.get<SelectableTemplate[]>(`${BASE}/selectable`, { documentType } as ApiQueryParams);
  }

  delete(id: string): Observable<ApiResponse<{ id: string }>> {
    return this.api.delete<{ id: string }>(`${BASE}/${id}`);
  }
}
