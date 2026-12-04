import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  AmendPurchaseOrderInput,
  ApiResponse,
  ApprovePurchaseOrderInput,
  CancelPurchaseOrderInput,
  CreateGrnInput,
  CreateLookupInput,
  CreateProductInput,
  CreatePurchaseOrderInput,
  CreatePurchaseReturnInput,
  CreateSupplierInput,
  CreateWarehouseInput,
  GrnListQuery,
  Paginated,
  ProductListQuery,
  PurchaseOrderListQuery,
  PurchaseReturnListQuery,
  StockLedgerQuery,
  StockQuery,
  SupplierListQuery,
  UpdateLookupInput,
  UpdateProductInput,
  UpdatePurchaseOrderInput,
  UpdateSupplierInput,
  UpdateWarehouseInput,
  WarehouseListQuery,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type {
  Grn,
  GrnListRow,
  LookupRow,
  Product,
  PurchaseOrder,
  PurchaseOrderAmendment,
  PurchaseOrderPrintData,
  PurchaseOrderListRow,
  PurchaseReturn,
  PurchaseReturnListRow,
  ReceivableLinesResponse,
  ReturnableLinesResponse,
  StockBalanceRow,
  StockLedgerRow,
  Supplier,
  Warehouse,
} from '../models/purchase.models';

@Injectable({ providedIn: 'root' })
export class SupplierService {
  private readonly api = inject(ApiService);

  list(filters: Partial<SupplierListQuery>): Observable<ApiResponse<Paginated<Supplier>>> {
    return this.api.get<Paginated<Supplier>>('/purchase/suppliers', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<Supplier>> {
    return this.api.get<Supplier>(`/purchase/suppliers/${id}`);
  }
  create(body: CreateSupplierInput): Observable<ApiResponse<Supplier>> {
    return this.api.post<Supplier>('/purchase/suppliers', body);
  }
  update(id: string, body: UpdateSupplierInput): Observable<ApiResponse<Supplier>> {
    return this.api.patch<Supplier>(`/purchase/suppliers/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/purchase/suppliers/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class ProductService {
  private readonly api = inject(ApiService);

  list(filters: Partial<ProductListQuery>): Observable<ApiResponse<Paginated<Product>>> {
    return this.api.get<Paginated<Product>>('/purchase/products', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<Product>> {
    return this.api.get<Product>(`/purchase/products/${id}`);
  }
  create(body: CreateProductInput): Observable<ApiResponse<Product>> {
    return this.api.post<Product>('/purchase/products', body);
  }
  update(id: string, body: UpdateProductInput): Observable<ApiResponse<Product>> {
    return this.api.patch<Product>(`/purchase/products/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/purchase/products/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class WarehouseService {
  private readonly api = inject(ApiService);

  list(filters: Partial<WarehouseListQuery>): Observable<ApiResponse<Paginated<Warehouse>>> {
    return this.api.get<Paginated<Warehouse>>('/warehouses', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<Warehouse>> {
    return this.api.get<Warehouse>(`/warehouses/${id}`);
  }
  create(body: CreateWarehouseInput): Observable<ApiResponse<Warehouse>> {
    return this.api.post<Warehouse>('/warehouses', body);
  }
  update(id: string, body: UpdateWarehouseInput): Observable<ApiResponse<Warehouse>> {
    return this.api.patch<Warehouse>(`/warehouses/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/warehouses/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class PurchaseOrderService {
  private readonly api = inject(ApiService);

  list(filters: Partial<PurchaseOrderListQuery>): Observable<ApiResponse<Paginated<PurchaseOrderListRow>>> {
    return this.api.get<Paginated<PurchaseOrderListRow>>('/purchase/orders', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<PurchaseOrder>> {
    return this.api.get<PurchaseOrder>(`/purchase/orders/${id}`);
  }
  create(body: CreatePurchaseOrderInput): Observable<ApiResponse<PurchaseOrder>> {
    return this.api.post<PurchaseOrder>('/purchase/orders', body);
  }
  update(id: string, body: UpdatePurchaseOrderInput): Observable<ApiResponse<PurchaseOrder>> {
    return this.api.patch<PurchaseOrder>(`/purchase/orders/${id}`, body);
  }
  submit(id: string): Observable<ApiResponse<PurchaseOrder>> {
    return this.api.post<PurchaseOrder>(`/purchase/orders/${id}/submit`, {});
  }
  decide(id: string, body: ApprovePurchaseOrderInput): Observable<ApiResponse<PurchaseOrder>> {
    return this.api.post<PurchaseOrder>(`/purchase/orders/${id}/approve`, body);
  }
  cancel(id: string, body: CancelPurchaseOrderInput): Observable<ApiResponse<PurchaseOrder>> {
    return this.api.post<PurchaseOrder>(`/purchase/orders/${id}/cancel`, body);
  }
  /** Amends an approved order — the change goes back for re-approval. */
  amend(id: string, body: AmendPurchaseOrderInput): Observable<ApiResponse<PurchaseOrder>> {
    return this.api.post<PurchaseOrder>(`/purchase/orders/${id}/amend`, body);
  }
  /** Letterhead, supplier, ship-to and line details for the printed copy. */
  printData(id: string): Observable<ApiResponse<PurchaseOrderPrintData>> {
    return this.api.get<PurchaseOrderPrintData>(`/purchase/orders/${id}/print`);
  }
    amendments(id: string): Observable<ApiResponse<PurchaseOrderAmendment[]>> {
    return this.api.get<PurchaseOrderAmendment[]>(`/purchase/orders/${id}/amend`);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/purchase/orders/${id}`);
  }
  receivableLines(id: string): Observable<ApiResponse<ReceivableLinesResponse>> {
    return this.api.get<ReceivableLinesResponse>(`/purchase/orders/${id}/receivable-lines`);
  }
}

@Injectable({ providedIn: 'root' })
export class GrnService {
  private readonly api = inject(ApiService);

  list(filters: Partial<GrnListQuery>): Observable<ApiResponse<Paginated<GrnListRow>>> {
    return this.api.get<Paginated<GrnListRow>>('/purchase/grns', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<Grn>> {
    return this.api.get<Grn>(`/purchase/grns/${id}`);
  }
  /** Creates and posts to stock in a single backend transaction. */
  createAndPost(body: CreateGrnInput): Observable<ApiResponse<Grn>> {
    return this.api.post<Grn>('/purchase/grns', body);
  }
  returnableLines(grnId: string): Observable<ApiResponse<ReturnableLinesResponse>> {
    return this.api.get<ReturnableLinesResponse>(`/purchase/grns/${grnId}/returnable-lines`);
  }
}

@Injectable({ providedIn: 'root' })
export class PurchaseReturnService {
  private readonly api = inject(ApiService);

  list(filters: Partial<PurchaseReturnListQuery>): Observable<ApiResponse<Paginated<PurchaseReturnListRow>>> {
    return this.api.get<Paginated<PurchaseReturnListRow>>('/purchase/returns', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<PurchaseReturn>> {
    return this.api.get<PurchaseReturn>(`/purchase/returns/${id}`);
  }
  /** Creates and posts the outward stock movement in a single backend transaction. */
  createAndPost(body: CreatePurchaseReturnInput): Observable<ApiResponse<PurchaseReturn>> {
    return this.api.post<PurchaseReturn>('/purchase/returns', body);
  }
}

/** One service for all six lookup masters; `type` is the URL segment, e.g. `brands`. */
@Injectable({ providedIn: 'root' })
export class LookupService {
  private readonly api = inject(ApiService);

  list(type: string, filters: { search?: string; isActive?: boolean; page?: number; pageSize?: number }): Observable<ApiResponse<Paginated<LookupRow>>> {
    return this.api.get<Paginated<LookupRow>>(`/purchase/lookups/${type}`, filters as ApiQueryParams);
  }
  create(type: string, body: CreateLookupInput): Observable<ApiResponse<LookupRow>> {
    return this.api.post<LookupRow>(`/purchase/lookups/${type}`, body);
  }
  update(type: string, id: string, body: UpdateLookupInput): Observable<ApiResponse<LookupRow>> {
    return this.api.patch<LookupRow>(`/purchase/lookups/${type}/${id}`, body);
  }
  delete(type: string, id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/purchase/lookups/${type}/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class InventoryService {
  private readonly api = inject(ApiService);

  stock(filters: Partial<StockQuery>): Observable<ApiResponse<Paginated<StockBalanceRow>>> {
    return this.api.get<Paginated<StockBalanceRow>>('/inventory/stock', filters as ApiQueryParams);
  }
  ledger(filters: Partial<StockLedgerQuery>): Observable<ApiResponse<Paginated<StockLedgerRow>>> {
    return this.api.get<Paginated<StockLedgerRow>>('/inventory/ledger', filters as ApiQueryParams);
  }
}
