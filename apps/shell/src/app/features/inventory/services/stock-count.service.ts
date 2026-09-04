import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  CreateStockCountInput,
  DecideStockCountInput,
  Paginated,
  RecordCountInput,
  StockCountListQuery,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { StockCount, StockCountListRow } from '../models/stock-count.models';

@Injectable({ providedIn: 'root' })
export class StockCountService {
  private readonly api = inject(ApiService);

  list(filters: Partial<StockCountListQuery>): Observable<ApiResponse<Paginated<StockCountListRow>>> {
    return this.api.get<Paginated<StockCountListRow>>('/inventory/stock-counts', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<StockCount>> {
    return this.api.get<StockCount>(`/inventory/stock-counts/${id}`);
  }
  /** Opens a sheet and freezes the system quantities onto it. */
  create(body: CreateStockCountInput): Observable<ApiResponse<StockCount>> {
    return this.api.post<StockCount>('/inventory/stock-counts', body);
  }
  recordCount(id: string, body: RecordCountInput): Observable<ApiResponse<StockCount>> {
    return this.api.post<StockCount>(`/inventory/stock-counts/${id}/count`, body);
  }
  submit(id: string): Observable<ApiResponse<StockCount>> {
    return this.api.post<StockCount>(`/inventory/stock-counts/${id}/submit`, {});
  }
  /** Approving generates the adjustment(s) that carry the variances to stock. */
  decide(id: string, body: DecideStockCountInput): Observable<ApiResponse<StockCount>> {
    return this.api.post<StockCount>(`/inventory/stock-counts/${id}/approve`, body);
  }
  cancel(id: string): Observable<ApiResponse<StockCount>> {
    return this.api.delete<StockCount>(`/inventory/stock-counts/${id}`);
  }
}
