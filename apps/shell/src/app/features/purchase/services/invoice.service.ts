import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  CancelInvoiceInput,
  CreateInvoiceInput,
  InvoiceListQuery,
  Paginated,
  RecordPaymentInput,
  UpdateInvoiceInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { GrnForInvoicing, InvoiceListRow, PurchaseInvoice, UninvoicedGrn } from '../models/invoice.models';

@Injectable({ providedIn: 'root' })
export class PurchaseInvoiceService {
  private readonly api = inject(ApiService);

  list(filters: Partial<InvoiceListQuery>): Observable<ApiResponse<Paginated<InvoiceListRow>>> {
    return this.api.get<Paginated<InvoiceListRow>>('/purchase/invoices', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<PurchaseInvoice>> {
    return this.api.get<PurchaseInvoice>(`/purchase/invoices/${id}`);
  }
  create(body: CreateInvoiceInput): Observable<ApiResponse<PurchaseInvoice>> {
    return this.api.post<PurchaseInvoice>('/purchase/invoices', body);
  }
  update(id: string, body: UpdateInvoiceInput): Observable<ApiResponse<PurchaseInvoice>> {
    return this.api.patch<PurchaseInvoice>(`/purchase/invoices/${id}`, body);
  }
  /** Verification is the gate to payment. */
  verify(id: string): Observable<ApiResponse<PurchaseInvoice>> {
    return this.api.post<PurchaseInvoice>(`/purchase/invoices/${id}/verify`, {});
  }
  recordPayment(id: string, body: RecordPaymentInput): Observable<ApiResponse<PurchaseInvoice>> {
    return this.api.post<PurchaseInvoice>(`/purchase/invoices/${id}/payments`, body);
  }
  cancel(id: string, body: CancelInvoiceInput): Observable<ApiResponse<PurchaseInvoice>> {
    return this.api.post<PurchaseInvoice>(`/purchase/invoices/${id}/cancel`, body);
  }
  /** Posted receipts with no invoice yet. */
  uninvoicedGrns(): Observable<ApiResponse<UninvoicedGrn[]>> {
    return this.api.get<UninvoicedGrn[]>('/purchase/invoices/uninvoiced-grns');
  }
  fromGrn(grnId: string): Observable<ApiResponse<GrnForInvoicing>> {
    return this.api.get<GrnForInvoicing>(`/purchase/invoices/from-grn/${grnId}`);
  }
}
