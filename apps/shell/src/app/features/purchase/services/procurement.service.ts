import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  ConvertQuotationInput,
  CreateQuotationInput,
  CreateRequisitionInput,
  CreateRfqInput,
  DecideRequisitionInput,
  Paginated,
  QuotationListQuery,
  RequisitionListQuery,
  RfqListQuery,
  UpdateQuotationInput,
  UpdateRequisitionInput,
  UpdateRfqInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type {
  Quotation,
  QuotationComparison,
  QuotationListRow,
  Requisition,
  RequisitionLineForRfq,
  RequisitionListRow,
  Rfq,
  RfqListRow,
  SourceableRequisition,
} from '../models/procurement.models';
import type { PurchaseOrder } from '../models/purchase.models';

@Injectable({ providedIn: 'root' })
export class RequisitionService {
  private readonly api = inject(ApiService);

  list(filters: Partial<RequisitionListQuery>): Observable<ApiResponse<Paginated<RequisitionListRow>>> {
    return this.api.get<Paginated<RequisitionListRow>>('/purchase/requisitions', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<Requisition>> {
    return this.api.get<Requisition>(`/purchase/requisitions/${id}`);
  }
  create(body: CreateRequisitionInput): Observable<ApiResponse<Requisition>> {
    return this.api.post<Requisition>('/purchase/requisitions', body);
  }
  update(id: string, body: UpdateRequisitionInput): Observable<ApiResponse<Requisition>> {
    return this.api.patch<Requisition>(`/purchase/requisitions/${id}`, body);
  }
  submit(id: string): Observable<ApiResponse<Requisition>> {
    return this.api.post<Requisition>(`/purchase/requisitions/${id}/submit`, {});
  }
  decide(id: string, body: DecideRequisitionInput): Observable<ApiResponse<Requisition>> {
    return this.api.post<Requisition>(`/purchase/requisitions/${id}/approve`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/purchase/requisitions/${id}`);
  }
  /** Approved requisitions still available to source. */
  sourceable(): Observable<ApiResponse<SourceableRequisition[]>> {
    return this.api.get<SourceableRequisition[]>('/purchase/requisitions/sourceable');
  }
  linesForRfq(id: string): Observable<ApiResponse<RequisitionLineForRfq[]>> {
    return this.api.get<RequisitionLineForRfq[]>(`/purchase/requisitions/${id}/lines`);
  }
}

@Injectable({ providedIn: 'root' })
export class RfqService {
  private readonly api = inject(ApiService);

  list(filters: Partial<RfqListQuery>): Observable<ApiResponse<Paginated<RfqListRow>>> {
    return this.api.get<Paginated<RfqListRow>>('/purchase/rfqs', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<Rfq>> {
    return this.api.get<Rfq>(`/purchase/rfqs/${id}`);
  }
  create(body: CreateRfqInput): Observable<ApiResponse<Rfq>> {
    return this.api.post<Rfq>('/purchase/rfqs', body);
  }
  update(id: string, body: UpdateRfqInput): Observable<ApiResponse<Rfq>> {
    return this.api.patch<Rfq>(`/purchase/rfqs/${id}`, body);
  }
  /** Records the issue to suppliers; email delivery is not built yet. */
  send(id: string): Observable<ApiResponse<Rfq>> {
    return this.api.post<Rfq>(`/purchase/rfqs/${id}/send`, {});
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/purchase/rfqs/${id}`);
  }
  comparison(id: string): Observable<ApiResponse<QuotationComparison>> {
    return this.api.get<QuotationComparison>(`/purchase/rfqs/${id}/comparison`);
  }
}

@Injectable({ providedIn: 'root' })
export class QuotationService {
  private readonly api = inject(ApiService);

  list(filters: Partial<QuotationListQuery>): Observable<ApiResponse<Paginated<QuotationListRow>>> {
    return this.api.get<Paginated<QuotationListRow>>('/purchase/quotations', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<Quotation>> {
    return this.api.get<Quotation>(`/purchase/quotations/${id}`);
  }
  create(body: CreateQuotationInput): Observable<ApiResponse<Quotation>> {
    return this.api.post<Quotation>('/purchase/quotations', body);
  }
  update(id: string, body: UpdateQuotationInput): Observable<ApiResponse<Quotation>> {
    return this.api.patch<Quotation>(`/purchase/quotations/${id}`, body);
  }
  /** Awards the business and rejects sibling quotations on the same RFQ. */
  select(id: string): Observable<ApiResponse<Quotation>> {
    return this.api.post<Quotation>(`/purchase/quotations/${id}/select`, {});
  }
  convert(id: string, body: ConvertQuotationInput): Observable<ApiResponse<PurchaseOrder>> {
    return this.api.post<PurchaseOrder>(`/purchase/quotations/${id}/convert`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/purchase/quotations/${id}`);
  }
}