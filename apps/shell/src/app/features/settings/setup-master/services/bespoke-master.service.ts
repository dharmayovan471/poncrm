import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  CreateApprovalWorkflowRuleInput,
  CreateBankAccountInput,
  CreateBankInput,
  CreateChartOfAccountInput,
  CreateDriverInput,
  CreateHolidayInput,
  CreateSalaryComponentInput,
  CreateTdsRateInput,
  CreateTemplateInput,
  CreateTransporterInput,
  CreateVehicleInput,
  Paginated,
  UpdateApprovalWorkflowRuleInput,
  UpdateBankAccountInput,
  UpdateBankInput,
  UpdateChartOfAccountInput,
  UpdateDriverInput,
  UpdateHolidayInput,
  UpdateSalaryComponentInput,
  UpdateTdsRateInput,
  UpdateTemplateInput,
  UpdateTransporterInput,
  UpdateVehicleInput,
} from '@pon/shared';

import { ApiService, type ApiQueryParams } from '../../../../core/api/api.service';
import type {
  ApprovalWorkflowRuleListRow,
  Bank,
  BankAccountListRow,
  ChartOfAccountListRow,
  Driver,
  Holiday,
  SalaryComponent,
  TdsRate,
  Template,
  Transporter,
  VehicleListRow,
} from '../models/setup-master.models';

export type MasterListFilters = { search?: string; isActive?: boolean; page?: number; pageSize?: number };

@Injectable({ providedIn: 'root' })
export class LogisticsMasterService {
  private readonly api = inject(ApiService);

  listDrivers(filters: MasterListFilters): Observable<ApiResponse<Paginated<Driver>>> {
    return this.api.get<Paginated<Driver>>('/logistics/drivers', filters as ApiQueryParams);
  }
  createDriver(body: CreateDriverInput): Observable<ApiResponse<Driver>> {
    return this.api.post<Driver>('/logistics/drivers', body);
  }
  updateDriver(id: string, body: UpdateDriverInput): Observable<ApiResponse<Driver>> {
    return this.api.patch<Driver>(`/logistics/drivers/${id}`, body);
  }
  deleteDriver(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/logistics/drivers/${id}`);
  }

  listVehicles(filters: MasterListFilters): Observable<ApiResponse<Paginated<VehicleListRow>>> {
    return this.api.get<Paginated<VehicleListRow>>('/logistics/vehicles', filters as ApiQueryParams);
  }
  createVehicle(body: CreateVehicleInput): Observable<ApiResponse<VehicleListRow>> {
    return this.api.post<VehicleListRow>('/logistics/vehicles', body);
  }
  updateVehicle(id: string, body: UpdateVehicleInput): Observable<ApiResponse<VehicleListRow>> {
    return this.api.patch<VehicleListRow>(`/logistics/vehicles/${id}`, body);
  }
  deleteVehicle(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/logistics/vehicles/${id}`);
  }

  listTransporters(filters: MasterListFilters): Observable<ApiResponse<Paginated<Transporter>>> {
    return this.api.get<Paginated<Transporter>>('/logistics/transporters', filters as ApiQueryParams);
  }
  createTransporter(body: CreateTransporterInput): Observable<ApiResponse<Transporter>> {
    return this.api.post<Transporter>('/logistics/transporters', body);
  }
  updateTransporter(id: string, body: UpdateTransporterInput): Observable<ApiResponse<Transporter>> {
    return this.api.patch<Transporter>(`/logistics/transporters/${id}`, body);
  }
  deleteTransporter(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/logistics/transporters/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class HrmsMasterService {
  private readonly api = inject(ApiService);

  listHolidays(filters: MasterListFilters): Observable<ApiResponse<Paginated<Holiday>>> {
    return this.api.get<Paginated<Holiday>>('/hrms/holidays', filters as ApiQueryParams);
  }
  createHoliday(body: CreateHolidayInput): Observable<ApiResponse<Holiday>> {
    return this.api.post<Holiday>('/hrms/holidays', body);
  }
  updateHoliday(id: string, body: UpdateHolidayInput): Observable<ApiResponse<Holiday>> {
    return this.api.patch<Holiday>(`/hrms/holidays/${id}`, body);
  }
  deleteHoliday(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/hrms/holidays/${id}`);
  }

  listSalaryComponents(filters: MasterListFilters): Observable<ApiResponse<Paginated<SalaryComponent>>> {
    return this.api.get<Paginated<SalaryComponent>>('/hrms/salary-components', filters as ApiQueryParams);
  }
  createSalaryComponent(body: CreateSalaryComponentInput): Observable<ApiResponse<SalaryComponent>> {
    return this.api.post<SalaryComponent>('/hrms/salary-components', body);
  }
  updateSalaryComponent(id: string, body: UpdateSalaryComponentInput): Observable<ApiResponse<SalaryComponent>> {
    return this.api.patch<SalaryComponent>(`/hrms/salary-components/${id}`, body);
  }
  deleteSalaryComponent(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/hrms/salary-components/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class FinanceMasterService {
  private readonly api = inject(ApiService);

  listChartOfAccounts(filters: MasterListFilters): Observable<ApiResponse<Paginated<ChartOfAccountListRow>>> {
    return this.api.get<Paginated<ChartOfAccountListRow>>('/finance/chart-of-accounts', filters as ApiQueryParams);
  }
  createChartOfAccount(body: CreateChartOfAccountInput): Observable<ApiResponse<ChartOfAccountListRow>> {
    return this.api.post<ChartOfAccountListRow>('/finance/chart-of-accounts', body);
  }
  updateChartOfAccount(id: string, body: UpdateChartOfAccountInput): Observable<ApiResponse<ChartOfAccountListRow>> {
    return this.api.patch<ChartOfAccountListRow>(`/finance/chart-of-accounts/${id}`, body);
  }
  deleteChartOfAccount(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/finance/chart-of-accounts/${id}`);
  }

  listTdsRates(filters: MasterListFilters): Observable<ApiResponse<Paginated<TdsRate>>> {
    return this.api.get<Paginated<TdsRate>>('/finance/tds-rates', filters as ApiQueryParams);
  }
  createTdsRate(body: CreateTdsRateInput): Observable<ApiResponse<TdsRate>> {
    return this.api.post<TdsRate>('/finance/tds-rates', body);
  }
  updateTdsRate(id: string, body: UpdateTdsRateInput): Observable<ApiResponse<TdsRate>> {
    return this.api.patch<TdsRate>(`/finance/tds-rates/${id}`, body);
  }
  deleteTdsRate(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/finance/tds-rates/${id}`);
  }

  listBanks(filters: MasterListFilters): Observable<ApiResponse<Paginated<Bank>>> {
    return this.api.get<Paginated<Bank>>('/finance/banks', filters as ApiQueryParams);
  }
  createBank(body: CreateBankInput): Observable<ApiResponse<Bank>> {
    return this.api.post<Bank>('/finance/banks', body);
  }
  updateBank(id: string, body: UpdateBankInput): Observable<ApiResponse<Bank>> {
    return this.api.patch<Bank>(`/finance/banks/${id}`, body);
  }
  deleteBank(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/finance/banks/${id}`);
  }

  listBankAccounts(filters: MasterListFilters): Observable<ApiResponse<Paginated<BankAccountListRow>>> {
    return this.api.get<Paginated<BankAccountListRow>>('/finance/bank-accounts', filters as ApiQueryParams);
  }
  createBankAccount(body: CreateBankAccountInput): Observable<ApiResponse<BankAccountListRow>> {
    return this.api.post<BankAccountListRow>('/finance/bank-accounts', body);
  }
  updateBankAccount(id: string, body: UpdateBankAccountInput): Observable<ApiResponse<BankAccountListRow>> {
    return this.api.patch<BankAccountListRow>(`/finance/bank-accounts/${id}`, body);
  }
  deleteBankAccount(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/finance/bank-accounts/${id}`);
  }
}

@Injectable({ providedIn: 'root' })
export class AdministrationMasterService {
  private readonly api = inject(ApiService);

  listApprovalWorkflowRules(filters: MasterListFilters): Observable<ApiResponse<Paginated<ApprovalWorkflowRuleListRow>>> {
    return this.api.get<Paginated<ApprovalWorkflowRuleListRow>>('/administration/approval-workflow-rules', filters as ApiQueryParams);
  }
  createApprovalWorkflowRule(body: CreateApprovalWorkflowRuleInput): Observable<ApiResponse<ApprovalWorkflowRuleListRow>> {
    return this.api.post<ApprovalWorkflowRuleListRow>('/administration/approval-workflow-rules', body);
  }
  updateApprovalWorkflowRule(id: string, body: UpdateApprovalWorkflowRuleInput): Observable<ApiResponse<ApprovalWorkflowRuleListRow>> {
    return this.api.patch<ApprovalWorkflowRuleListRow>(`/administration/approval-workflow-rules/${id}`, body);
  }
  deleteApprovalWorkflowRule(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/administration/approval-workflow-rules/${id}`);
  }

  listTemplates(filters: MasterListFilters): Observable<ApiResponse<Paginated<Template>>> {
    return this.api.get<Paginated<Template>>('/administration/templates', filters as ApiQueryParams);
  }
  createTemplate(body: CreateTemplateInput): Observable<ApiResponse<Template>> {
    return this.api.post<Template>('/administration/templates', body);
  }
  updateTemplate(id: string, body: UpdateTemplateInput): Observable<ApiResponse<Template>> {
    return this.api.patch<Template>(`/administration/templates/${id}`, body);
  }
  deleteTemplate(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/administration/templates/${id}`);
  }
}
