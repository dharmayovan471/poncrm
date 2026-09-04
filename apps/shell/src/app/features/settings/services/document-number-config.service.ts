import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, DocumentType, PreviewDocumentNumberInput, UpsertDocumentNumberConfigInput } from '@pon/shared';

import { ApiService } from '../../../core/api/api.service';
import type { DocumentNumberConfig } from '../models/document-number-config.models';

@Injectable({ providedIn: 'root' })
export class DocumentNumberConfigService {
  private readonly api = inject(ApiService);

  list(): Observable<ApiResponse<DocumentNumberConfig[]>> {
    return this.api.get<DocumentNumberConfig[]>('/masters/document-number-configs');
  }
  get(docType: DocumentType): Observable<ApiResponse<DocumentNumberConfig>> {
    return this.api.get<DocumentNumberConfig>(`/masters/document-number-configs/${docType}`);
  }
  upsert(docType: DocumentType, input: UpsertDocumentNumberConfigInput): Observable<ApiResponse<DocumentNumberConfig>> {
    return this.api.put<DocumentNumberConfig>(`/masters/document-number-configs/${docType}`, input);
  }
  preview(input: PreviewDocumentNumberInput): Observable<ApiResponse<{ preview: string }>> {
    return this.api.post<{ preview: string }>('/masters/document-number-configs/preview', input);
  }
}
