import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  AssignLeadInput,
  BulkUpdateLeadInput,
  ConvertLeadInput,
  CreateLeadInput,
  LeadListQuery,
  MarkLeadLostInput,
  Paginated,
  QualifyLeadInput,
  UpdateLeadInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { Lead, TimelineEntry } from '../models/lead.models';

export type LeadListFilters = Partial<LeadListQuery>;

/** Thin wrapper around `ApiService` for `/api/tenant/leads` and its detail-level actions. */
@Injectable({ providedIn: 'root' })
export class LeadService {
  private readonly api = inject(ApiService);

  list(filters: LeadListFilters): Observable<ApiResponse<Paginated<Lead>>> {
    return this.api.get<Paginated<Lead>>('/tenant/leads', filters as ApiQueryParams);
  }

  get(id: string): Observable<ApiResponse<Lead>> {
    return this.api.get<Lead>(`/tenant/leads/${id}`);
  }

  create(body: CreateLeadInput & { confirmDuplicate?: boolean }): Observable<ApiResponse<Lead>> {
    return this.api.post<Lead>('/tenant/leads', body);
  }

  update(id: string, body: UpdateLeadInput): Observable<ApiResponse<Lead>> {
    return this.api.patch<Lead>(`/tenant/leads/${id}`, body);
  }

  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/tenant/leads/${id}`);
  }

  assign(id: string, body: AssignLeadInput): Observable<ApiResponse<Lead>> {
    return this.api.post<Lead>(`/tenant/leads/${id}/assign`, body);
  }

  qualify(id: string, body: QualifyLeadInput): Observable<ApiResponse<Lead>> {
    return this.api.post<Lead>(`/tenant/leads/${id}/qualify`, body);
  }

  convert(id: string, body: ConvertLeadInput): Observable<ApiResponse<Lead>> {
    return this.api.post<Lead>(`/tenant/leads/${id}/convert`, body);
  }

  markLost(id: string, body: MarkLeadLostInput): Observable<ApiResponse<Lead>> {
    return this.api.post<Lead>(`/tenant/leads/${id}/mark-lost`, body);
  }

  timeline(id: string): Observable<ApiResponse<TimelineEntry[]>> {
    return this.api.get<TimelineEntry[]>(`/tenant/leads/${id}/timeline`);
  }

  /** Live "is this Lead No. already taken?" check for a manually-entered number — `excludeId` lets an edit check against every *other* lead. */
  checkNumber(value: string, excludeId?: string): Observable<ApiResponse<{ available: boolean }>> {
    return this.api.get<{ available: boolean }>('/tenant/leads/check-number', excludeId ? { value, excludeId } : { value });
  }

  /** Same-origin, cookie-authenticated CSV download URL for the given filters - use with a real `<a>`/`window.open`, not fetch+blob. `ids` scopes the export to a specific bulk selection instead of everything matching the filters. */
  exportUrl(filters: LeadListFilters, ids?: string[]): string {
    const params: ApiQueryParams = { ...(filters as ApiQueryParams) };
    if (ids && ids.length > 0) params['ids'] = ids.join(',');
    return `${this.api.toApiPath('/tenant/reports/leads/export')}${this.api.toQueryString(params)}`;
  }

  /** The bulk-action bar (Assign Owner / Change Status / Change Priority) — one call, applied to every selected id. */
  bulkUpdate(body: BulkUpdateLeadInput): Observable<ApiResponse<LeadBulkUpdateResult>> {
    return this.api.patch<LeadBulkUpdateResult>('/tenant/leads/bulk', body);
  }

  /** CSV import — header row uses the same column names Export produces. */
  importCsv(file: File): Observable<ApiResponse<LeadImportResult>> {
    const form = new FormData();
    form.append('file', file);
    return this.api.post<LeadImportResult>('/tenant/leads/import', form);
  }
}

export interface LeadBulkUpdateResult {
  updated: number;
  failed: number;
  results: Array<{ id: string; success: boolean; lead?: Lead; message?: string }>;
}

export interface LeadImportResult {
  imported: number;
  failed: number;
  results: Array<{ row: number; success: boolean; leadNumber?: string; message?: string }>;
}
