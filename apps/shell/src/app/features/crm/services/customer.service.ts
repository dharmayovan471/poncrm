import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  ContactListQuery,
  ConvertLeadToCustomerInput,
  CreateBankDetailInput,
  CreateContactInput,
  CreateCustomerDivisionInput,
  CreateCustomerInput,
  CustomerDivisionListQuery,
  CustomerListQuery,
  Paginated,
  UpdateBankDetailInput,
  UpdateContactInput,
  UpdateCustomerDivisionInput,
  UpdateCustomerInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type { BankDetail, Contact, Customer, CustomerDetail, CustomerDivision, CustomerDivisionSummary } from '../models/customer.models';

@Injectable({ providedIn: 'root' })
export class CustomerService {
  private readonly api = inject(ApiService);

  list(filters: Partial<CustomerListQuery>): Observable<ApiResponse<Paginated<Customer>>> {
    return this.api.get<Paginated<Customer>>('/crm/customers', filters as ApiQueryParams);
  }
  get(id: string): Observable<ApiResponse<CustomerDetail>> {
    return this.api.get<CustomerDetail>(`/crm/customers/${id}`);
  }
  create(body: CreateCustomerInput): Observable<ApiResponse<Customer>> {
    return this.api.post<Customer>('/crm/customers', body);
  }
  update(id: string, body: UpdateCustomerInput): Observable<ApiResponse<Customer>> {
    return this.api.patch<Customer>(`/crm/customers/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/crm/customers/${id}`);
  }

  /** Promotes a won lead to an account. Refused if the lead was already converted. */
  convertLead(leadId: string, body: ConvertLeadToCustomerInput): Observable<ApiResponse<{ customer: Customer; contact: Contact | null }>> {
    return this.api.post<{ customer: Customer; contact: Contact | null }>(`/tenant/leads/${leadId}/convert-to-customer`, body);
  }

  /** Live "is this Customer Code already taken?" check for a manually-entered code — `excludeId` lets an edit check against every *other* customer. */
  checkNumber(value: string, excludeId?: string): Observable<ApiResponse<{ available: boolean }>> {
    return this.api.get<{ available: boolean }>('/crm/customers/check-number', excludeId ? { value, excludeId } : { value });
  }
}

@Injectable({ providedIn: 'root' })
export class ContactService {
  private readonly api = inject(ApiService);

  list(filters: Partial<ContactListQuery>): Observable<ApiResponse<Paginated<Contact>>> {
    return this.api.get<Paginated<Contact>>('/crm/contacts', filters as ApiQueryParams);
  }
  create(body: CreateContactInput): Observable<ApiResponse<Contact>> {
    return this.api.post<Contact>('/crm/contacts', body);
  }
  update(id: string, body: UpdateContactInput): Observable<ApiResponse<Contact>> {
    return this.api.patch<Contact>(`/crm/contacts/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/crm/contacts/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class CustomerDivisionService {
  private readonly api = inject(ApiService);

  list(filters: Partial<CustomerDivisionListQuery> & { customerId: string }): Observable<ApiResponse<Paginated<CustomerDivision>>> {
    return this.api.get<Paginated<CustomerDivision>>('/crm/customer-divisions', filters as ApiQueryParams);
  }
  /** Item 7's Divisions-tab table in one call — every division for a customer, each with its Lead/Opportunity counts. */
  summaryForCustomer(customerId: string): Observable<ApiResponse<CustomerDivisionSummary[]>> {
    return this.api.get<CustomerDivisionSummary[]>(`/crm/customers/${customerId}/division-summary`);
  }
  create(body: CreateCustomerDivisionInput): Observable<ApiResponse<CustomerDivision>> {
    return this.api.post<CustomerDivision>('/crm/customer-divisions', body);
  }
  update(id: string, body: UpdateCustomerDivisionInput): Observable<ApiResponse<CustomerDivision>> {
    return this.api.patch<CustomerDivision>(`/crm/customer-divisions/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/crm/customer-divisions/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class BankDetailService {
  private readonly api = inject(ApiService);

  list(customerId: string): Observable<ApiResponse<BankDetail[]>> {
    return this.api.get<BankDetail[]>(`/crm/customers/${customerId}/bank-details`);
  }
  create(customerId: string, body: Omit<CreateBankDetailInput, 'customerId'>): Observable<ApiResponse<BankDetail>> {
    return this.api.post<BankDetail>(`/crm/customers/${customerId}/bank-details`, body);
  }
  update(id: string, body: UpdateBankDetailInput): Observable<ApiResponse<BankDetail>> {
    return this.api.patch<BankDetail>(`/crm/bank-details/${id}`, body);
  }
  delete(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/crm/bank-details/${id}`);
  }
}
