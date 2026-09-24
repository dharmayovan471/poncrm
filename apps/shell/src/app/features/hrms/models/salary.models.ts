import type { SalaryCalculationType, SalaryRevisionReason } from '@pon/shared';

export type SalaryStructureStatus = 'DRAFT' | 'ACTIVE' | 'SUPERSEDED' | 'CANCELLED';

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
}

/** A line as the server resolved it — amounts here are computed, never typed. */
export interface ResolvedStructureItem {
  componentId: string;
  componentCode: string;
  componentName: string;
  componentType: 'EARNING' | 'DEDUCTION';
  calculationType: SalaryCalculationType;
  percentage: number | null;
  amount: number;
  isEmployerContribution: boolean;
  partOfPfWages: boolean;
  partOfEsiWages: boolean;
  proRataOnLop: boolean;
  displayOrder: number;
}

export interface StructureTotals {
  grossEarnings: number;
  totalDeductions: number;
  employerContributions: number;
  netSalary: number;
  ctc: number;
}

export interface StructurePreview {
  items: ResolvedStructureItem[];
  totals: StructureTotals;
}

export interface SalaryStructure {
  id: string;
  employeeId: string;
  /** Null on the first structure — an opening salary is not a revision. */
  revisionNumber: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: SalaryStructureStatus;
  revisionReason: SalaryRevisionReason;
  remarks: string | null;
  grossEarnings: string;
  totalDeductions: string;
  employerContributions: string;
  netSalary: string;
  ctc: string;
  previousStructureId: string | null;
  approvedAt: string | null;
  createdAt: string;
}

/** A structure together with the lines it froze at the time it was approved. */
export interface SalaryStructureDetail extends SalaryStructure {
  items: ResolvedStructureItem[];
}

export interface SalaryRevision {
  id: string;
  revisionNumber: string;
  effectiveFrom: string;
  reason: SalaryRevisionReason;
  remarks: string | null;
  previousCtc: string | null;
  newCtc: string;
  /** Derived server-side so every screen shows the same delta. */
  changeAmount: number;
  changePercent: number | null;
  approvedAt: string | null;
}

export interface SalaryHistory {
  structures: SalaryStructure[];
  revisions: SalaryRevision[];
}

/** One row of the structure editor, before the server resolves it. */
export interface StructureLineDraft {
  componentId: string;
  calculationType: SalaryCalculationType;
  percentage: number | null;
  amount: number | null;
  displayOrder: number;
}
