import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse, DashboardKey } from '@pon/shared';

import { ApiService } from '../../core/api/api.service';

export interface SavedDashboardFilter {
  id: string;
  name: string;
  filters: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

/**
 * Named, replayable dashboard filter sets ("Save Filter" in the Lead & CRM
 * Dashboard filter spec). Private to the signed-in user — there is no
 * tenant-wide "shared view" concept here, just a personal shortcut.
 */
@Injectable({ providedIn: 'root' })
export class SavedFilterService {
  private readonly api = inject(ApiService);

  list(dashboardKey: DashboardKey): Observable<ApiResponse<SavedDashboardFilter[]>> {
    return this.api.get<SavedDashboardFilter[]>('/dashboard/saved-filters', { dashboardKey });
  }

  /** Saving over an existing name replaces it rather than accumulating duplicates. */
  save(dashboardKey: DashboardKey, name: string, filters: Record<string, unknown>): Observable<ApiResponse<SavedDashboardFilter>> {
    return this.api.post<SavedDashboardFilter>('/dashboard/saved-filters', { dashboardKey, name, filters });
  }

  delete(id: string): Observable<ApiResponse<{ id: string }>> {
    return this.api.delete<{ id: string }>(`/dashboard/saved-filters/${id}`);
  }
}
