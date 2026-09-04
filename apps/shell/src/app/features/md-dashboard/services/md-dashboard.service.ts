import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse } from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { MdDashboard, MdDashboardFilters } from '../models/md-dashboard.models';

@Injectable({ providedIn: 'root' })
export class MdDashboardService {
  private readonly api = inject(ApiService);

  get(filters: MdDashboardFilters): Observable<ApiResponse<MdDashboard>> {
    return this.api.get<MdDashboard>('/tenant/dashboard/md', filters as ApiQueryParams);
  }
}
