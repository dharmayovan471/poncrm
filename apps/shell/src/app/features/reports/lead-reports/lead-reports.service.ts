import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, LeadListQuery, Paginated } from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { Lead } from '../../leads/models/lead.models';

@Injectable({ providedIn: 'root' })
export class LeadReportsService {
  private readonly api = inject(ApiService);

  list(filters: Partial<LeadListQuery>): Observable<ApiResponse<Paginated<Lead>>> {
    return this.api.get<Paginated<Lead>>('/tenant/reports/leads', filters as ApiQueryParams);
  }

  /** Same-origin, cookie-authenticated CSV download URL for the given filters - use with a real `<a>`/`window.open`, not fetch+blob. */
  exportUrl(filters: Partial<LeadListQuery>): string {
    return `${this.api.toApiPath('/tenant/reports/leads/export')}${this.api.toQueryString(filters as ApiQueryParams)}`;
  }
}
