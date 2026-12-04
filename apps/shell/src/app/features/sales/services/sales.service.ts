import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  AcceptNegotiationInput,
  ApiResponse,
  ApproveSaleOrderInput,
  CancelSaleOrderInput,
  CancelSalesInvoiceInput,
  ConvertSalesQuotationInput,
  CreateCustomerSpecialPriceInput,
  CreateDeliveryInput,
  CreateNegotiationInput,
  SaveDeliveryPlanBody,
  CreatePriceListInput,
  CreatePriceListItemInput,
  CreateProposalInput,
  CreateProposalVersionInput,
  CreateQuotationRevisionInput,
  CreateSaleOrderInput,
  CustomerSpecialPriceListQuery,
  CreateSalesInvoiceInput,
  CreateSalesQuotationInput,
  DecideNegotiationApprovalInput,
  DecideProposalInput,
  DecideSalesQuotationInput,
  DeliveryListQuery,
  NegotiationListQuery,
  Paginated,
  PriceListItemListQuery,
  PriceListListQuery,
  ProposalListQuery,
  RecordNegotiationEventInput,
  RecordSalesPaymentInput,
  SaleOrderListQuery,
  SalesInvoiceListQuery,
  SalesQuotationListQuery,
  SetupMasterListQuery,
  TermsSetListQuery,
  CreateTermsSetInput,
  UpdateTermsSetInput,
  UpdateCustomerSpecialPriceInput,
  UpdatePriceListInput,
  UpdatePriceListItemInput,
  UpdateSaleOrderInput,
  UpdateSalesQuotationInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type {
  CustomerSpecialPriceRow,
  Delivery,
  DeliverableLine,
  DeliverableSaleOrder,
  DeliveryForInvoicing,
  DeliveryListRow,
  Driver,
  NegotiationDashboard,
  NegotiationDetail,
  NegotiationListRow,
  PriceListItemRow,
  PriceListRow,
  ProposalDetail,
  ProposalListRow,
  ProposalVersion,
  QuotationRevision,
  ResolvedPrice,
  RevisionComparison,
  SaleOrder,
  SaleOrderListRow,
  SalesDashboard,
  SalesInvoice,
  SalesInvoiceListRow,
  SalesQuotation,
  SalesQuotationListRow,
  TermsSet,
  Transporter,
  UninvoicedDelivery,
  Vehicle,
  DeliveryPlan,
  DeliveryPlanBoard,
} from '../models/sales.models';

@Injectable({ providedIn: 'root' })
export class SalesQuotationService {
  private readonly api = inject(ApiService);

  list(filters: Partial<SalesQuotationListQuery>): Observable<ApiResponse<Paginated<SalesQuotationListRow>>> {
    return this.api.get<Paginated<SalesQuotationListRow>>('/sales/quotations', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<SalesQuotation>> {
    return this.api.get<SalesQuotation>(`/sales/quotations/${id}`);
  }
  create(body: CreateSalesQuotationInput): Observable<ApiResponse<SalesQuotation>> {
    return this.api.post<SalesQuotation>('/sales/quotations', body);
  }
  update(id: string, body: UpdateSalesQuotationInput): Observable<ApiResponse<SalesQuotation>> {
    return this.api.patch<SalesQuotation>(`/sales/quotations/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/sales/quotations/${id}`);
  }
  /** Send / accept / reject / mark expired — one endpoint, the target status names the action. */
  decide(id: string, body: DecideSalesQuotationInput): Observable<ApiResponse<SalesQuotation>> {
    return this.api.post<SalesQuotation>(`/sales/quotations/${id}/decide`, body);
  }
  /** Turns an accepted quotation into a draft sale order; returns the new order. */
  convert(id: string, body: ConvertSalesQuotationInput): Observable<ApiResponse<SaleOrder>> {
    return this.api.post<SaleOrder>(`/sales/quotations/${id}/convert`, body);
  }
}

@Injectable({ providedIn: 'root' })
export class SaleOrderService {
  private readonly api = inject(ApiService);

  list(filters: Partial<SaleOrderListQuery>): Observable<ApiResponse<Paginated<SaleOrderListRow>>> {
    return this.api.get<Paginated<SaleOrderListRow>>('/sales/orders', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<SaleOrder>> {
    return this.api.get<SaleOrder>(`/sales/orders/${id}`);
  }
  create(body: CreateSaleOrderInput): Observable<ApiResponse<SaleOrder>> {
    return this.api.post<SaleOrder>('/sales/orders', body);
  }
  update(id: string, body: UpdateSaleOrderInput): Observable<ApiResponse<SaleOrder>> {
    return this.api.patch<SaleOrder>(`/sales/orders/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/sales/orders/${id}`);
  }
  /** Draft -> Pending Approval (if the value requires it) or straight to Confirmed. */
  submit(id: string): Observable<ApiResponse<SaleOrder>> {
    return this.api.post<SaleOrder>(`/sales/orders/${id}/submit`, {});
  }
  decide(id: string, body: ApproveSaleOrderInput): Observable<ApiResponse<SaleOrder>> {
    return this.api.post<SaleOrder>(`/sales/orders/${id}/approve`, body);
  }
  cancel(id: string, body: CancelSaleOrderInput): Observable<ApiResponse<SaleOrder>> {
    return this.api.post<SaleOrder>(`/sales/orders/${id}/cancel`, body);
  }
  /** Outstanding lines still open to deliver — the starting point for building a Delivery. */
  deliverableLines(id: string): Observable<ApiResponse<{ saleOrder: DeliverableSaleOrder; lines: DeliverableLine[] }>> {
    return this.api.get<{ saleOrder: DeliverableSaleOrder; lines: DeliverableLine[] }>(`/sales/orders/${id}/deliverable-lines`);
  }
  deliveryPlan(id: string): Observable<ApiResponse<DeliveryPlan>> {
    return this.api.get<DeliveryPlan>(`/sales/orders/${id}/delivery-plan`);
  }
  saveDeliveryPlan(id: string, body: SaveDeliveryPlanBody): Observable<ApiResponse<DeliveryPlan>> {
    return this.api.put<DeliveryPlan>(`/sales/orders/${id}/delivery-plan`, body);
  }
  deliveryPlanBoard(query: { to?: string; customerId?: string; warehouseId?: string; search?: string }): Observable<ApiResponse<DeliveryPlanBoard>> {
    return this.api.get<DeliveryPlanBoard>('/sales/delivery-plan', query as ApiQueryParams);
  }
}

@Injectable({ providedIn: 'root' })
export class DeliveryService {
  private readonly api = inject(ApiService);

  list(filters: Partial<DeliveryListQuery>): Observable<ApiResponse<Paginated<DeliveryListRow>>> {
    return this.api.get<Paginated<DeliveryListRow>>('/sales/deliveries', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<Delivery>> {
    return this.api.get<Delivery>(`/sales/deliveries/${id}`);
  }
  /** Creates and posts in one call — a delivery is never a draft, matching GRN. */
  createAndPost(body: CreateDeliveryInput): Observable<ApiResponse<Delivery>> {
    return this.api.post<Delivery>('/sales/deliveries', body);
  }
}

@Injectable({ providedIn: 'root' })
export class SalesInvoiceService {
  private readonly api = inject(ApiService);

  list(filters: Partial<SalesInvoiceListQuery>): Observable<ApiResponse<Paginated<SalesInvoiceListRow>>> {
    return this.api.get<Paginated<SalesInvoiceListRow>>('/sales/invoices', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<SalesInvoice>> {
    return this.api.get<SalesInvoice>(`/sales/invoices/${id}`);
  }
  /** Creates and issues in one call — an invoice is never a draft, matching Delivery/GRN. */
  createAndIssue(body: CreateSalesInvoiceInput): Observable<ApiResponse<SalesInvoice>> {
    return this.api.post<SalesInvoice>('/sales/invoices', body);
  }
  recordPayment(id: string, body: RecordSalesPaymentInput): Observable<ApiResponse<SalesInvoice>> {
    return this.api.post<SalesInvoice>(`/sales/invoices/${id}/payments`, body);
  }
  cancel(id: string, body: CancelSalesInvoiceInput): Observable<ApiResponse<SalesInvoice>> {
    return this.api.post<SalesInvoice>(`/sales/invoices/${id}/cancel`, body);
  }
  /** Posted deliveries with no invoice yet — the "still to be billed" worklist. */
  uninvoicedDeliveries(): Observable<ApiResponse<UninvoicedDelivery[]>> {
    return this.api.get<UninvoicedDelivery[]>('/sales/invoices/uninvoiced-deliveries');
  }
  /** Pre-fill data for raising an invoice against a posted delivery. */
  fromDelivery(deliveryId: string): Observable<ApiResponse<DeliveryForInvoicing>> {
    return this.api.get<DeliveryForInvoicing>(`/sales/invoices/from-delivery/${deliveryId}`);
  }
}

@Injectable({ providedIn: 'root' })
export class SalesDashboardService {
  private readonly api = inject(ApiService);

  get(filters: {
    dateFrom?: string;
    dateTo?: string;
    warehouseId?: string;
    customerId?: string;
    divisionId?: string;
    salesTeamId?: string;
  }): Observable<ApiResponse<SalesDashboard>> {
    return this.api.get<SalesDashboard>('/sales/dashboard', filters as ApiQueryParams);
  }
}

@Injectable({ providedIn: 'root' })
export class TransporterService {
  private readonly api = inject(ApiService);

  list(filters: Partial<SetupMasterListQuery>): Observable<ApiResponse<Paginated<Transporter>>> {
    return this.api.get<Paginated<Transporter>>('/logistics/transporters', filters as ApiQueryParams);
  }
}

@Injectable({ providedIn: 'root' })
export class VehicleService {
  private readonly api = inject(ApiService);

  list(filters: Partial<SetupMasterListQuery>): Observable<ApiResponse<Paginated<Vehicle>>> {
    return this.api.get<Paginated<Vehicle>>('/logistics/vehicles', filters as ApiQueryParams);
  }
}

@Injectable({ providedIn: 'root' })
export class DriverService {
  private readonly api = inject(ApiService);

  list(filters: Partial<SetupMasterListQuery>): Observable<ApiResponse<Paginated<Driver>>> {
    return this.api.get<Paginated<Driver>>('/logistics/drivers', filters as ApiQueryParams);
  }
}

@Injectable({ providedIn: 'root' })
export class PriceListService {
  private readonly api = inject(ApiService);

  list(filters: Partial<PriceListListQuery>): Observable<ApiResponse<Paginated<PriceListRow>>> {
    return this.api.get<Paginated<PriceListRow>>('/sales/pricing/price-lists', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<PriceListRow>> {
    return this.api.get<PriceListRow>(`/sales/pricing/price-lists/${id}`);
  }
  create(body: CreatePriceListInput): Observable<ApiResponse<PriceListRow>> {
    return this.api.post<PriceListRow>('/sales/pricing/price-lists', body);
  }
  update(id: string, body: UpdatePriceListInput): Observable<ApiResponse<PriceListRow>> {
    return this.api.patch<PriceListRow>(`/sales/pricing/price-lists/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/sales/pricing/price-lists/${id}`);
  }

  items(id: string, filters: Partial<PriceListItemListQuery>): Observable<ApiResponse<Paginated<PriceListItemRow>>> {
    return this.api.get<Paginated<PriceListItemRow>>(`/sales/pricing/price-lists/${id}/items`, filters as ApiQueryParams);
  }
  addItem(id: string, body: CreatePriceListItemInput): Observable<ApiResponse<PriceListItemRow>> {
    return this.api.post<PriceListItemRow>(`/sales/pricing/price-lists/${id}/items`, body);
  }
  updateItem(id: string, itemId: string, body: UpdatePriceListItemInput): Observable<ApiResponse<PriceListItemRow>> {
    return this.api.patch<PriceListItemRow>(`/sales/pricing/price-lists/${id}/items/${itemId}`, body);
  }
  deleteItem(id: string, itemId: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/sales/pricing/price-lists/${id}/items/${itemId}`);
  }
}

@Injectable({ providedIn: 'root' })
export class CustomerPriceService {
  private readonly api = inject(ApiService);

  list(filters: Partial<CustomerSpecialPriceListQuery>): Observable<ApiResponse<Paginated<CustomerSpecialPriceRow>>> {
    return this.api.get<Paginated<CustomerSpecialPriceRow>>('/sales/pricing/customer-prices', filters as ApiQueryParams);
  }
  create(body: CreateCustomerSpecialPriceInput): Observable<ApiResponse<CustomerSpecialPriceRow>> {
    return this.api.post<CustomerSpecialPriceRow>('/sales/pricing/customer-prices', body);
  }
  update(id: string, body: UpdateCustomerSpecialPriceInput): Observable<ApiResponse<CustomerSpecialPriceRow>> {
    return this.api.patch<CustomerSpecialPriceRow>(`/sales/pricing/customer-prices/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/sales/pricing/customer-prices/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class PricingResolveService {
  private readonly api = inject(ApiService);

  /** The rate this customer is entitled to for this product, with its provenance. */
  resolve(params: { productId: string; customerId?: string; quantity?: number; onDate?: string }): Observable<ApiResponse<ResolvedPrice>> {
    return this.api.get<ResolvedPrice>('/sales/pricing/resolve', params as ApiQueryParams);
  }
}

@Injectable({ providedIn: 'root' })
export class QuotationRevisionService {
  private readonly api = inject(ApiService);

  list(quotationId: string): Observable<ApiResponse<QuotationRevision[]>> {
    return this.api.get<QuotationRevision[]>(`/sales/quotations/${quotationId}/revisions`);
  }
  create(quotationId: string, body: CreateQuotationRevisionInput): Observable<ApiResponse<QuotationRevision>> {
    return this.api.post<QuotationRevision>(`/sales/quotations/${quotationId}/revisions`, body);
  }
  compare(quotationId: string, from: number, to: number): Observable<ApiResponse<RevisionComparison>> {
    return this.api.get<RevisionComparison>(`/sales/quotations/${quotationId}/revision-comparison`, { from, to });
  }
}

@Injectable({ providedIn: 'root' })
export class NegotiationService {
  private readonly api = inject(ApiService);

  list(filters: Partial<NegotiationListQuery>): Observable<ApiResponse<Paginated<NegotiationListRow>>> {
    return this.api.get<Paginated<NegotiationListRow>>('/sales/negotiations', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<NegotiationDetail>> {
    return this.api.get<NegotiationDetail>(`/sales/negotiations/${id}`);
  }
  create(body: CreateNegotiationInput): Observable<ApiResponse<NegotiationDetail>> {
    return this.api.post<NegotiationDetail>('/sales/negotiations', body);
  }
  recordEvent(id: string, body: RecordNegotiationEventInput): Observable<ApiResponse<NegotiationDetail>> {
    return this.api.post<NegotiationDetail>(`/sales/negotiations/${id}/events`, body);
  }
  requestApproval(id: string): Observable<ApiResponse<NegotiationDetail>> {
    return this.api.post<NegotiationDetail>(`/sales/negotiations/${id}/request-approval`, {});
  }
  decideApproval(id: string, body: DecideNegotiationApprovalInput): Observable<ApiResponse<NegotiationDetail>> {
    return this.api.post<NegotiationDetail>(`/sales/negotiations/${id}/decide`, body);
  }
  accept(id: string, body: AcceptNegotiationInput): Observable<ApiResponse<{ negotiation: NegotiationDetail; revision: QuotationRevision }>> {
    return this.api.post<{ negotiation: NegotiationDetail; revision: QuotationRevision }>(`/sales/negotiations/${id}/accept`, body);
  }
  close(id: string, remarks?: string): Observable<ApiResponse<NegotiationDetail>> {
    return this.api.post<NegotiationDetail>(`/sales/negotiations/${id}/close`, { remarks });
  }
  /** KPIs and charts for the Negotiation Dashboard — one round trip (spec §28). */
  dashboard(filters: { dateFrom?: string; dateTo?: string; customerId?: string }): Observable<ApiResponse<NegotiationDashboard>> {
    return this.api.get<NegotiationDashboard>('/sales/negotiations/dashboard', filters as ApiQueryParams);
  }
}

@Injectable({ providedIn: 'root' })
export class ProposalService {
  private readonly api = inject(ApiService);

  list(filters: Partial<ProposalListQuery>): Observable<ApiResponse<Paginated<ProposalListRow>>> {
    return this.api.get<Paginated<ProposalListRow>>('/crm/proposals', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<ProposalDetail>> {
    return this.api.get<ProposalDetail>(`/crm/proposals/${id}`);
  }
  create(body: CreateProposalInput): Observable<ApiResponse<ProposalDetail>> {
    return this.api.post<ProposalDetail>('/crm/proposals', body);
  }
  createVersion(id: string, body: CreateProposalVersionInput): Observable<ApiResponse<ProposalVersion>> {
    return this.api.post<ProposalVersion>(`/crm/proposals/${id}/versions`, body);
  }
  decide(id: string, body: DecideProposalInput): Observable<ApiResponse<ProposalDetail>> {
    return this.api.post<ProposalDetail>(`/crm/proposals/${id}/decide`, body);
  }
  /** Raises a priced quotation from the opportunity's CRM products and closes the proposal. */
  convertToQuotation(
    id: string,
    body: { quotationDate: string },
  ): Observable<ApiResponse<{ proposal: ProposalDetail; quotation: SalesQuotation; linesQuoted: number; linesSkipped: number; linesWithoutPrice: number }>> {
    return this.api.post<{ proposal: ProposalDetail; quotation: SalesQuotation; linesQuoted: number; linesSkipped: number; linesWithoutPrice: number }>(
      `/crm/proposals/${id}/convert`,
      body,
    );
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/crm/proposals/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class TermsSetService {
  private readonly api = inject(ApiService);

  list(filters: Partial<TermsSetListQuery>): Observable<ApiResponse<Paginated<TermsSet>>> {
    return this.api.get<Paginated<TermsSet>>('/tenant/terms-sets', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<TermsSet>> {
    return this.api.get<TermsSet>(`/tenant/terms-sets/${id}`);
  }
  create(body: CreateTermsSetInput): Observable<ApiResponse<TermsSet>> {
    return this.api.post<TermsSet>('/tenant/terms-sets', body);
  }
  update(id: string, body: UpdateTermsSetInput): Observable<ApiResponse<TermsSet>> {
    return this.api.patch<TermsSet>(`/tenant/terms-sets/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/tenant/terms-sets/${id}`);
  }
}
