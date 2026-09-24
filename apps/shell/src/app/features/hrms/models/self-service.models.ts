import type {
  AttendanceStatus,
  EmploymentBehaviour,
  ExitStatus,
  HrRequestStatus,
  LoanKind,
  LoanStatus,
  ReimbursementStatus,
} from '@pon/shared';

/**
 * Employee self-service (§45).
 *
 * Every shape here comes from `/api/hrms/me`, which takes no employee id —
 * these are always the signed-in employee's own figures.
 */

export interface SelfProfile {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string | null;
  officialEmail: string | null;
  personalEmail: string | null;
  mobile: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  joiningDate: string | null;
  confirmationDate: string | null;
  designation: string | null;
  department: string | null;
  grade: string | null;
  branch: string | null;
  employmentStatus: string | null;
  employmentBehaviour: EmploymentBehaviour | null;
  /** Present only while an exit is in progress. The settlement is deliberately not shown. */
  exit: { noticeDate: string; lastWorkingDate: string; status: ExitStatus } | null;
  leaveSummary: { year: number; available: number; types: number };
}

export interface SelfShift {
  status: AttendanceStatus;
  shiftCode: string | null;
  shiftStartTime: string | null;
  shiftEndTime: string | null;
}

export interface SelfAttendanceDay {
  id: string;
  attendanceDate: string;
  status: AttendanceStatus;
  shiftCode: string | null;
  shiftStartTime: string | null;
  shiftEndTime: string | null;
  checkIn: string | null;
  checkOut: string | null;
  workedMinutes: number | null;
  lateMinutes: number | null;
  earlyOutMinutes: number | null;
  overtimeMinutes: number | null;
  permissionMinutes: number | null;
  payableDays: string;
  source: string;
  remarks: string | null;
}

export interface SelfAttendance {
  summary: {
    periodStart: string;
    periodEnd: string;
    payableDays: number;
    workingDays: number;
    present: number;
    absent: number;
    lateMinutes: number;
    overtimeMinutes: number;
  };
  days: SelfAttendanceDay[];
}

export interface SelfPayslip {
  id: string;
  documentNumber: string;
  year: number;
  month: number;
  periodStart: string;
  periodEnd: string;
  payableDays: string;
  grossEarnings: string;
  totalDeductions: string;
  netPay: string;
  publishedAt: string | null;
}

export interface SelfPayslipItem {
  id: string;
  kind: 'EARNING' | 'DEDUCTION' | 'EMPLOYER_CONTRIBUTION';
  componentCode: string | null;
  componentName: string;
  /** Before any loss-of-pay proration; the payslip prints what was actually paid. */
  fullAmount: string;
  amount: string;
  isStatutory: boolean;
  calculationNote: string | null;
  displayOrder: number;
}

export interface SelfPayslipDetail extends Omit<SelfPayslip, 'publishedAt'> {
  employeeCode: string;
  employeeName: string;
  publishedAt: string | null;
  items: SelfPayslipItem[];
}

export interface SelfLeaveBalance {
  leaveTypeId: string;
  code: string;
  name: string;
  isPaid: boolean;
  allowHalfDay: boolean;
  requiresDocument: boolean;
  minNoticeDays: number;
  openingBalance: string;
  accrued: string;
  taken: string;
  encashed: string;
  adjusted: string;
  /** Days already spoken for by a pending request. */
  reserved: string;
  /** Recomputed from the rows, never read from a stored total. */
  available: number;
}

export interface SelfLeaveRequest {
  id: string;
  documentNumber: string;
  leaveTypeName: string;
  fromDate: string;
  toDate: string;
  fromPortion: string;
  toPortion: string;
  totalDays: string;
  balanceAtRequest: string;
  reason: string;
  status: HrRequestStatus;
  decisionRemarks: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface SelfLeave {
  year: number;
  balances: SelfLeaveBalance[];
  requests: SelfLeaveRequest[];
}

export interface SelfLeaveType {
  id: string;
  code: string;
  name: string;
  isPaid: boolean;
  allowHalfDay: boolean;
  requiresDocument: boolean;
  minNoticeDays: number;
  maxConsecutiveDays: number | null;
}

export interface SelfRequests {
  year: number;
  onDuty: {
    id: string;
    documentNumber: string;
    fromDate: string;
    toDate: string;
    purpose: string | null;
    location: string | null;
    workingDays: string;
    reason: string;
    status: HrRequestStatus;
    decisionRemarks: string | null;
  }[];
  permissions: {
    id: string;
    documentNumber: string;
    permissionDate: string;
    fromTime: string;
    toTime: string;
    minutes: number;
    reason: string;
    status: HrRequestStatus;
    decisionRemarks: string | null;
  }[];
  overtime: {
    id: string;
    documentNumber: string;
    overtimeDate: string;
    claimedMinutes: number;
    approvedMinutes: number | null;
    reason: string | null;
    status: HrRequestStatus;
    decisionRemarks: string | null;
  }[];
}

export interface SelfMoney {
  loans: {
    id: string;
    documentNumber: string;
    kind: LoanKind;
    principalAmount: string;
    emiAmount: string;
    outstandingPrincipal: string;
    totalRepaid: string;
    tenureMonths: number;
    status: LoanStatus;
    requestDate: string;
    disbursedDate: string | null;
    purpose: string | null;
  }[];
  claims: {
    id: string;
    documentNumber: string;
    category: string;
    expenseDate: string;
    claimedAmount: string;
    approvedAmount: string | null;
    description: string;
    status: ReimbursementStatus;
    decisionRemarks: string | null;
  }[];
  outstanding: number;
  awaitingPayment: number;
}
