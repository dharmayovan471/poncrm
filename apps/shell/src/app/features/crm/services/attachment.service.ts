import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, AttachmentScope } from '@pon/shared';

import { ApiService } from '../../../core/api/api.service';
import type { Attachment } from '../models/product-requirement.models';

export interface AttachmentParent {
  scope: AttachmentScope;
  leadId?: string;
  opportunityId?: string;
  productRequirementId?: string;
  answerId?: string;
}

@Injectable({ providedIn: 'root' })
export class AttachmentService {
  private readonly api = inject(ApiService);

  list(parent: AttachmentParent): Observable<ApiResponse<Attachment[]>> {
    return this.api.get<Attachment[]>('/tenant/attachments', { ...parent });
  }

  upload(parent: AttachmentParent, file: File): Observable<ApiResponse<Attachment>> {
    const form = new FormData();
    form.append('file', file);
    form.append('scope', parent.scope);
    if (parent.leadId) form.append('leadId', parent.leadId);
    if (parent.opportunityId) form.append('opportunityId', parent.opportunityId);
    if (parent.productRequirementId) form.append('productRequirementId', parent.productRequirementId);
    if (parent.answerId) form.append('answerId', parent.answerId);
    return this.api.post<Attachment>('/tenant/attachments', form);
  }

  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/tenant/attachments/${id}`);
  }

  downloadUrl(id: string): string {
    return this.api.toApiPath(`/tenant/attachments/${id}/download`);
  }

  download(id: string): Observable<Blob> {
    return this.api.getBlob(`/tenant/attachments/${id}/download`);
  }
}
