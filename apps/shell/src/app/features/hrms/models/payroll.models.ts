import type { PayrollRunStatus, PayslipItemKind, StatutoryTypeCode } from '@pon/shared';

/** A problem validation found, and whether it stops the run being approved. */
export interface PayrollValidationIssue {
  severity: 'ERROR' | 'WARNING';
  code: string;
  message: string;
  employeeId?: string;
  employeeCode?: string;
}

export interface PayrollRun {
  id: string;
  documentNumber: string;
  year: number;
  month: number;
  periodStart: string;
  periodEnd: string;
  status: PayrollRunStatus;
  /** The loss-of-pay basis used, copied at calculation so later changes cannot restate it. */
  lopBasis: string | null;
  employeeCount: number;
  grossEarnings: string;
  totalDeductions: string;
  employerContributions: string;
  netPayable: string;
  validationIssues: PayrollValidationIssue[];
  calculatedAt: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  remarks: string | null;
  createdAt: string;
}

export interface Payslip {
  id: string;
  payrollRunId: string;
  employeeId: string;
  /** Allocated on approval, not on calculation. */
  documentNumber: string | null;
  employeeCode: string;
  employeeName: string;
  fatherName: string | null;
  designation: string | null;
  department: string | null;
  joiningDate: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  pan: string | null;
  uan: string | null;
  esiNumber: string | null;
  payrollDays: string;
  payableDays: string;
  lopDays: string;
  paidLeaveDays: string;
  unpaidLeaveDays: string;
  weekOffDays: string;
  fhNhDays: string;
  overtimeMinutes: number;
  grossEarnings: string;
  totalDeductions: string;
  employerContributions: string;
  netPay: string;
  pfWages: string;
  esiWages: string;
  /** The template version this payslip was generated with, once it has been. */
  templateVersionId: string | null;
  isPublished: boolean;
  publishedAt: string | null;
}

export interface PayslipItem {
  id: string;
  componentCode: string;
  componentName: string;
  kind: PayslipItemKind;
  /** What the structure said before loss of pay was applied. */
  fullAmount: string;
  amount: string;
  isStatutory: boolean;
  /** How the figure was arrived at, in words. */
  calculationNote: string | null;
  displayOrder: number;
}

export interface PayslipDetail extends Payslip {
  items: PayslipItem[];
}

export interface PayrollRunDetail extends PayrollRun {
  payslips: Payslip[];
}

export interface CalculateResult {
  run: PayrollRun;
  issues: PayrollValidationIssue[];
}

/* ------------------------------- statutory ------------------------------ */

export interface StatutorySettings {
  id: string | null;
  pfEnabled: boolean;
  esiEnabled: boolean;
  ptEnabled: boolean;
  tdsEnabled: boolean;
  lwfEnabled: boolean;
  defaultStateCode: string | null;
  pfEstablishmentCode: string | null;
  esiEstablishmentCode: string | null;
  tanNumber: string | null;
}

export interface StatutorySlab {
  fromAmount: number;
  /** Null means "and above". */
  toAmount: number | null;
  amount?: number;
  percent?: number;
}

export interface StatutoryRate {
  id: string;
  statutoryType: StatutoryTypeCode;
  stateCode: string | null;
  effectiveFrom: string;
  /** Null while this is the rate in force. */
  effectiveTo: string | null;
  employeeRate: string | null;
  employerRate: string | null;
  wageCeiling: string | null;
  capAtCeiling: boolean;
  eligibilityCeiling: string | null;
  slabs: StatutorySlab[];
  monthOverrides: Record<string, number>;
  standardDeduction: string | null;
  rounding: string;
  notes: string | null;
}

export interface StatutoryFormApplicability {
  id: string;
  establishmentType: string;
  actName: string;
  ruleReference: string | null;
  formCode: string;
  formName: string;
  /** An HR report id (e.g. 'salary-register') this form maps to, or null. */
  reportId: string | null;
  /** A document-template documentType (e.g. 'PAYSLIP') this form maps to, or null. */
  documentType: string | null;
  requiredFieldsNote: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface PayrollSettings {
  id?: string;
  /** False when the tenant has not been through payroll setup. */
  configured?: boolean;
  lopBasis: string;
  payrollDay: number;
  netRounding: string;
  permissionMaxMinutesPerRequest?: number;
  permissionMaxPerMonth?: number;
  permissionMaxMinutesPerMonth?: number;
}
