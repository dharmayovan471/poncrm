import type { ClearanceStatus, ExitStatus, FnfItemSource, FnfStatus } from '@pon/shared';

export interface ClearanceItem {
  id: string;
  exitId: string;
  department: string;
  description: string | null;
  status: ClearanceStatus;
  remarks: string | null;
  /** What this department says is still owed, carried into the settlement. */
  recoveryAmount: string;
  clearedBy: string | null;
  clearedAt: string | null;
}

export interface EmployeeExit {
  id: string;
  employeeId: string;
  employeeCode: string;
  firstName: string;
  lastName: string | null;
  designation: string | null;
  joiningDate: string | null;
  noticeDate: string;
  lastWorkingDate: string;
  noticeDaysRequired: number;
  /** Derived from the dates, not typed in. */
  noticeDaysServed: number;
  noticeShortfallWaived: boolean;
  status: ExitStatus;
  remarks: string | null;
  createdAt: string;
}

export interface FnfItem {
  id?: string;
  source: FnfItemSource;
  /** True for anything paid out, false for anything recovered. */
  isEarning: boolean;
  label: string;
  amount: string | number;
  /** "8 day(s) at 986.67 a day" — the arithmetic, printed. */
  calculationNote: string | null;
  referenceId?: string | null;
  referenceNumber?: string | null;
  displayOrder: number;
}

export interface Settlement {
  id: string;
  exitId: string;
  employeeId: string;
  documentNumber: string;
  employeeCode: string;
  employeeName: string;
  designation: string | null;
  joiningDate: string | null;
  lastWorkingDate: string;
  periodStart: string;
  periodEnd: string;
  payableDays: string;
  payrollDays: string;
  leaveEncashmentDays: string;
  noticeShortfallDays: number;
  totalEarnings: string;
  totalDeductions: string;
  /** Negative when the employee owes the company more than is due to them. */
  netPayable: string;
  status: FnfStatus;
  remarks: string | null;
  computedAt: string | null;
  approvedAt: string | null;
  paidAt: string | null;
}

export interface SettlementDetail extends Settlement {
  items: FnfItem[];
}

/** What a compute returns: the settlement, its lines, and how much leave was there to encash. */
export interface ComputedSettlement extends SettlementDetail {
  encashableDays: number;
}

export interface ExitDetail extends Omit<EmployeeExit, 'employeeCode' | 'firstName' | 'lastName' | 'designation' | 'joiningDate'> {
  exitTypeId: string | null;
  exitReasonId: string | null;
  clearance: ClearanceItem[];
  settlement: Settlement | null;
}
