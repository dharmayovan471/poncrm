import type { DayPortion, HrRequestStatus, OnDutyPurpose, OvertimeBasis } from '@pon/shared';

/** Fields every request kind shares, so the list UI can treat them alike. */
export interface HrRequestBase {
  id: string;
  documentNumber: string;
  employeeId: string;
  employeeCode: string;
  firstName: string;
  lastName: string | null;
  status: HrRequestStatus;
  decidedAt: string | null;
  decisionRemarks: string | null;
  createdAt: string;
}

export interface OnDutyRequest extends HrRequestBase {
  fromDate: string;
  toDate: string;
  dayPortion: DayPortion;
  purpose: OnDutyPurpose;
  location: string | null;
  reason: string;
  /** Working days covered, weekly offs and holidays excluded. */
  workingDays: string;
}

export interface PermissionRequest extends HrRequestBase {
  permissionDate: string;
  fromTime: string;
  toTime: string;
  minutes: number;
  reason: string;
}

export interface OvertimeClaim extends HrRequestBase {
  overtimeDate: string;
  overtimeTypeId: string;
  overtimeTypeName: string;
  /** What the register measured, copied when the claim was raised. */
  recordedMinutes: number;
  claimedMinutes: number;
  approvedMinutes: number | null;
  /** Frozen at approval, so a later edit to the type cannot restate this claim. */
  rateBasis: OvertimeBasis | null;
  rateMultiplier: string | null;
  rateFlatPerHour: string | null;
  reason: string | null;
}

export interface OvertimeType {
  id: string;
  code: string;
  name: string;
  description: string | null;
  calculationBasis: OvertimeBasis;
  multiplier: string;
  flatRatePerHour: string | null;
  /** 0 means no cap. */
  maxMinutesPerDay: number;
  isDefault: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface PermissionUsage {
  monthStart: string;
  monthEnd: string;
  used: number;
  minutesUsed: number;
  maxPerMonth: number;
  maxMinutesPerMonth: number;
  maxMinutesPerRequest: number;
}

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
