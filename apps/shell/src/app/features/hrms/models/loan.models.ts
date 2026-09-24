import type { LoanInterestMethod, LoanKind, LoanStatus, ReimbursementStatus } from '@pon/shared';

export interface LoanInstalment {
  number: number;
  principal: number;
  interest: number;
  amount: number;
  /** What is still owed after this instalment. */
  balance: number;
}

export interface LoanSchedule {
  emiAmount: number;
  totalInterest: number;
  totalPayable: number;
  instalments: LoanInstalment[];
}

export interface EmployeeLoan {
  id: string;
  documentNumber: string;
  employeeId: string;
  employeeCode: string;
  firstName: string;
  lastName: string | null;
  kind: LoanKind;
  principalAmount: string;
  interestMethod: LoanInterestMethod;
  interestRate: string;
  tenureMonths: number;
  emiAmount: string;
  totalInterest: string;
  /** Rebuilt from the repayment rows, never nudged. */
  outstandingPrincipal: string;
  totalRepaid: string;
  requestDate: string;
  disbursedDate: string | null;
  firstDeductionYear: number | null;
  firstDeductionMonth: number | null;
  purpose: string | null;
  status: LoanStatus;
  decidedAt: string | null;
  decisionRemarks: string | null;
  createdAt: string;
}

export interface LoanRepayment {
  id: string;
  source: 'PAYROLL' | 'MANUAL' | 'WAIVER' | 'SETTLEMENT';
  payrollRunId: string | null;
  repaymentDate: string;
  amount: string;
  principalComponent: string;
  interestComponent: string;
  outstandingAfter: string;
  notes: string | null;
  createdAt: string;
}

export interface LoanDetail extends EmployeeLoan {
  repayments: LoanRepayment[];
}

export interface ReimbursementClaim {
  id: string;
  documentNumber: string;
  employeeId: string;
  employeeCode: string;
  firstName: string;
  lastName: string | null;
  category: string;
  expenseDate: string;
  claimedAmount: string;
  /** Null until decided; may be less than claimed, never more. */
  approvedAmount: string | null;
  description: string;
  isTaxable: boolean;
  status: ReimbursementStatus;
  decidedAt: string | null;
  decisionRemarks: string | null;
  /** The run that paid it, once one has. */
  paidInRunId: string | null;
  createdAt: string;
}
