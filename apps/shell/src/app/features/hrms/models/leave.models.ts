import type {
  DayPortion,
  HrRequestStatus,
  LeaveAccrualMethod,
  LeaveApplicableGender,
  LeaveLedgerReason,
} from '@pon/shared';

export interface LeaveType {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isPaid: boolean;
  accrualMethod: LeaveAccrualMethod;
  annualQuota: string;
  accrualPerMonth: string;
  carryForwardAllowed: boolean;
  maxCarryForwardDays: string;
  encashmentAllowed: boolean;
  allowHalfDay: boolean;
  maxConsecutiveDays: number;
  minNoticeDays: number;
  requiresDocument: boolean;
  allowNegativeBalance: boolean;
  applicableAfterMonths: number;
  applicableGender: LeaveApplicableGender;
  /** Whether a weekly off or holiday between two leave days is itself charged. */
  sandwichWeeklyOff: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface LeavePolicy {
  id: string;
  name: string;
  description: string | null;
  employeeCategoryId: string | null;
  gradeId: string | null;
  isActive: boolean;
  leaveTypes: Array<{ leaveTypeId: string; leaveTypeName: string }>;
  createdAt: string;
}

export interface LeaveBalance {
  id: string;
  employeeId: string;
  employeeCode: string;
  firstName: string;
  lastName: string | null;
  leaveTypeId: string;
  leaveTypeCode: string;
  leaveTypeName: string;
  isPaid: boolean;
  year: number;
  openingBalance: string;
  accrued: string;
  taken: string;
  encashed: string;
  adjusted: string;
  /** Held against approved-but-not-yet-taken leave. */
  reserved: string;
  /** What is genuinely free to spend today. */
  available: number;
}

export interface LeaveLedgerRow {
  id: string;
  leaveTypeId: string;
  leaveTypeName: string;
  reason: LeaveLedgerReason;
  /** Signed: positive credits, negative debits. */
  days: string;
  balanceAfter: string;
  leaveRequestId: string | null;
  notes: string | null;
  createdAt: string;
}

export interface LeaveDayBreakdown {
  leaveDate: string;
  dayPortion: DayPortion;
  days: number;
  /** Why a day inside the range cost nothing, or was sandwiched. */
  excludedReason: string | null;
}

export interface LeavePreview {
  days: LeaveDayBreakdown[];
  totalDays: number;
  excludedDays: number;
  sandwichedDays: number;
  available: number;
  year: number;
  leaveTypeName: string;
  isPaid: boolean;
  /** Policy problems, stated rather than enforced — the form explains them. */
  violations: string[];
}

export interface LeaveRequest {
  id: string;
  documentNumber: string;
  employeeId: string;
  employeeCode: string;
  firstName: string;
  lastName: string | null;
  leaveTypeId: string;
  leaveTypeName: string;
  isPaid: boolean;
  fromDate: string;
  toDate: string;
  fromPortion: DayPortion;
  toPortion: DayPortion;
  totalDays: string;
  reason: string;
  balanceAtRequest: string | null;
  status: HrRequestStatus;
  decidedAt: string | null;
  decisionRemarks: string | null;
  createdAt: string;
}

export interface AccrualRun {
  id: string;
  year: number;
  month: number;
  employeesCredited: number;
  daysCredited: string;
  runAt: string;
}

export interface CarryForwardRun {
  id: string;
  fromYear: number;
  employeesProcessed: number;
  daysCarried: string;
  daysLapsed: string;
  runAt: string;
}
