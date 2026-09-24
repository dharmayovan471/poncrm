import type { Numeric } from '../../../purchase/models/purchase.models';

/** A row from any registry master (`/api/masters/:type`) — both the 'plain' and 'system' shapes. */
export interface MasterRow {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  description: string | null;
  parentId?: string | null;
  ratePercent?: Numeric | null;
  sortOrder?: number;
  /** Employment statuses only — what the application branches on, alongside the tenant-editable label. */
  behaviour?: string | null;
  isActive: boolean;
  isSystem?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ModuleProgress {
  module: string;
  configured: number;
  total: number;
  percent: number;
}

export interface SetupProgress {
  overall: number;
  modules: ModuleProgress[];
}

/* --------------------------------- Logistics --------------------------------- */

export interface Driver {
  id: string;
  name: string;
  licenseNumber: string | null;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface VehicleListRow {
  id: string;
  vehicleNumber: string;
  vehicleTypeId: string | null;
  vehicleTypeName: string | null;
  capacity: Numeric | null;
  driverId: string | null;
  driverName: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface Transporter {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  addressLine1: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  isActive: boolean;
  createdAt: string;
}

/* ----------------------------------- HRMS ------------------------------------ */

export interface Holiday {
  id: string;
  name: string;
  holidayDate: string;
  isRecurringYearly: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface SalaryComponent {
  id: string;
  code: string;
  name: string;
  componentType: 'EARNING' | 'DEDUCTION';
  isEmployerContribution: boolean;
  isStatutory: boolean;
  partOfPfWages: boolean;
  partOfEsiWages: boolean;
  proRataOnLop: boolean;
  isTaxable: boolean;
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
}

/* --------------------------------- Finance ------------------------------------ */

export interface ChartOfAccountListRow {
  id: string;
  code: string;
  name: string;
  accountGroupId: string | null;
  accountGroupName: string | null;
  parentId: string | null;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  isActive: boolean;
  createdAt: string;
}

export interface TdsRate {
  id: string;
  code: string;
  name: string;
  section: string | null;
  ratePercent: Numeric;
  isActive: boolean;
  createdAt: string;
}

export interface Bank {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  createdAt: string;
}

export interface BankAccountListRow {
  id: string;
  bankId: string;
  bankName: string;
  accountNumber: string;
  ifsc: string | null;
  branch: string | null;
  isActive: boolean;
  createdAt: string;
}

/* ----------------------------- Administration --------------------------------- */

export interface ApprovalWorkflowRuleListRow {
  id: string;
  module: string;
  documentType: string;
  level: number;
  approverRoleId: string | null;
  approverRoleName: string | null;
  minAmount: Numeric | null;
  maxAmount: Numeric | null;
  condition: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface Template {
  id: string;
  type: 'EMAIL' | 'SMS' | 'WHATSAPP' | 'NOTIFICATION';
  name: string;
  subject: string | null;
  body: string;
  variables: string[];
  isActive: boolean;
  createdAt: string;
}
