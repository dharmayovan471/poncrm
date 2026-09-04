import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  AdjustmentListQuery,
  ApiResponse,
  CancelPurchaseOrderInput,
  CreateAdjustmentInput,
  CreateOpeningStockInput,
  CreateTransferInput,
  DecideAdjustmentInput,
  DispatchTransferInput,
  OpeningStockListQuery,
  Paginated,
  ReceiveTransferInput,
  TransferListQuery,
  UpdateAdjustmentInput,
  UpdateOpeningStockInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type {
  AdjustmentListRow,
  OpeningStock,
  OpeningStockListRow,
  StockAdjustment,
  StockTransfer,
  TransferListRow,
} from '../models/stock-operations.models';

@Injectable({ providedIn: 'root' })
export class StockAdjustmentService {
  private readonly api = inject(ApiService);

  list(filters: Partial<AdjustmentListQuery>): Observable<ApiResponse<Paginated<AdjustmentListRow>>> {
    return this.api.get<Paginated<AdjustmentListRow>>('/inventory/adjustments', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<StockAdjustment>> {
    return this.api.get<StockAdjustment>(`/inventory/adjustments/${id}`);
  }
  create(body: CreateAdjustmentInput): Observable<ApiResponse<StockAdjustment>> {
    return this.api.post<StockAdjustment>('/inventory/adjustments', body);
  }
  update(id: string, body: UpdateAdjustmentInput): Observable<ApiResponse<StockAdjustment>> {
    return this.api.patch<StockAdjustment>(`/inventory/adjustments/${id}`, body);
  }
  submit(id: string): Observable<ApiResponse<StockAdjustment>> {
    return this.api.post<StockAdjustment>(`/inventory/adjustments/${id}/submit`, {});
  }
  decide(id: string, body: DecideAdjustmentInput): Observable<ApiResponse<StockAdjustment>> {
    return this.api.post<StockAdjustment>(`/inventory/adjustments/${id}/approve`, body);
  }
  /** Writes the approved adjustment to stock. */
  post(id: string): Observable<ApiResponse<StockAdjustment>> {
    return this.api.post<StockAdjustment>(`/inventory/adjustments/${id}/post`, {});
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/inventory/adjustments/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class StockTransferService {
  private readonly api = inject(ApiService);

  list(filters: Partial<TransferListQuery>): Observable<ApiResponse<Paginated<TransferListRow>>> {
    return this.api.get<Paginated<TransferListRow>>('/inventory/transfers', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<StockTransfer>> {
    return this.api.get<StockTransfer>(`/inventory/transfers/${id}`);
  }
  create(body: CreateTransferInput): Observable<ApiResponse<StockTransfer>> {
    return this.api.post<StockTransfer>('/inventory/transfers', body);
  }
  approve(id: string): Observable<ApiResponse<StockTransfer>> {
    return this.api.post<StockTransfer>(`/inventory/transfers/${id}/approve`, {});
  }
  /** Stock leaves the source and becomes in-transit; the destination is not credited. */
  dispatch(id: string, body: DispatchTransferInput): Observable<ApiResponse<StockTransfer>> {
    return this.api.post<StockTransfer>(`/inventory/transfers/${id}/dispatch`, body);
  }
  /** Only this step raises destination stock. */
  receive(id: string, body: ReceiveTransferInput): Observable<ApiResponse<StockTransfer>> {
    return this.api.post<StockTransfer>(`/inventory/transfers/${id}/receive`, body);
  }
  cancel(id: string, body: CancelPurchaseOrderInput): Observable<ApiResponse<StockTransfer>> {
    return this.api.post<StockTransfer>(`/inventory/transfers/${id}/cancel`, body);
  }
}

@Injectable({ providedIn: 'root' })
export class OpeningStockService {
  private readonly api = inject(ApiService);

  list(filters: Partial<OpeningStockListQuery>): Observable<ApiResponse<Paginated<OpeningStockListRow>>> {
    return this.api.get<Paginated<OpeningStockListRow>>('/inventory/opening-stock', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<OpeningStock>> {
    return this.api.get<OpeningStock>(`/inventory/opening-stock/${id}`);
  }
  create(body: CreateOpeningStockInput): Observable<ApiResponse<OpeningStock>> {
    return this.api.post<OpeningStock>('/inventory/opening-stock', body);
  }
  update(id: string, body: UpdateOpeningStockInput): Observable<ApiResponse<OpeningStock>> {
    return this.api.patch<OpeningStock>(`/inventory/opening-stock/${id}`, body);
  }
  /** Posts balances through the ledger. */
  post(id: string): Observable<ApiResponse<OpeningStock>> {
    return this.api.post<OpeningStock>(`/inventory/opening-stock/${id}/post`, {});
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/inventory/opening-stock/${id}`);
  }
}
