import type { AttendanceSource, AttendanceStatus } from '@pon/shared';

export interface Shift {
  id: string;
  code: string;
  name: string;
  description: string | null;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  graceLateMinutes: number;
  graceEarlyMinutes: number;
  fullDayMinutes: number;
  halfDayMinutes: number;
  /** Day-of-week numbers, 0 = Sunday. */
  weeklyOffDays: number[];
  alternateOffDay: number | null;
  /** Which occurrences of `alternateOffDay` are off, e.g. [2, 4]. */
  alternateOffWeeks: number[];
  overtimeAfterMinutes: number;
  isDefault: boolean;
  isActive: boolean;
}

export interface ShiftAssignment {
  id: string;
  shiftId: string;
  shiftCode: string;
  shiftName: string;
  startTime: string;
  endTime: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  remarks: string | null;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  employeeCode: string;
  firstName: string;
  lastName: string | null;
  attendanceDate: string;
  shiftCode: string | null;
  shiftStartTime: string | null;
  shiftEndTime: string | null;
  status: AttendanceStatus;
  source: AttendanceSource;
  checkIn: string | null;
  checkOut: string | null;
  workedMinutes: number;
  lateMinutes: number;
  earlyOutMinutes: number;
  overtimeMinutes: number;
  payableDays: string;
  isLocked: boolean;
  remarks: string | null;
}

/** One cell of the month grid. */
export interface SheetCell {
  id: string;
  status: AttendanceStatus;
  payableDays: string;
  checkIn: string | null;
  checkOut: string | null;
  lateMinutes: number;
  overtimeMinutes: number;
  isLocked: boolean;
}

export interface SheetEmployee {
  employeeId: string;
  employeeCode: string;
  name: string;
  /** Keyed by YYYY-MM-DD. A date with no entry has no row generated yet. */
  days: Record<string, SheetCell>;
  present: number;
  halfDays: number;
  absent: number;
  weeklyOff: number;
  holiday: number;
  onLeave: number;
  notMarked: number;
  payableDays: number;
  overtimeMinutes: number;
  lateMinutes: number;
}

export interface AttendanceSheet {
  fromDate: string;
  toDate: string;
  dates: string[];
  employees: SheetEmployee[];
  /** What a payroll run would refuse on — surfaced before it is run. */
  unmarkedDays: number;
}

export interface RosterResult {
  created: number;
  skipped: number;
  employees: number;
  days: number;
}

export interface AttendancePeriodLock {
  id: string;
  periodStart: string;
  periodEnd: string;
  lockedAt: string;
  unlockedAt: string | null;
  remarks: string | null;
  daysLocked?: number;
}

export interface AttendanceCorrection {
  id: string;
  attendanceId: string;
  employeeId: string;
  employeeCode: string;
  firstName: string;
  lastName: string | null;
  attendanceDate: string;
  previousStatus: AttendanceStatus;
  requestedStatus: AttendanceStatus;
  requestedCheckIn: string | null;
  requestedCheckOut: string | null;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  decidedAt: string | null;
  decisionRemarks: string | null;
  createdAt: string;
}

export interface BulkMarkResult {
  saved: number;
  failed: number;
  results: { employeeId: string; attendanceDate: string; status: string; error?: string }[];
}
