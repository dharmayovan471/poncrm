import { Injectable, inject } from '@angular/core';
import type {
  ApiResponse,
  AssignShiftInput,
  BulkMarkAttendanceInput,
  CreateAttendanceCorrectionInput,
  DecideAttendanceCorrectionInput,
  GenerateRosterInput,
  LockAttendancePeriodInput,
  MarkAttendanceInput,
  ShiftInput,
} from '@pon/shared';
import type { Observable } from 'rxjs';

import { ApiService, type ApiQueryParams } from '../../../core/api/api.service';
import type {
  AttendanceCorrection,
  AttendancePeriodLock,
  AttendanceRecord,
  AttendanceSheet,
  BulkMarkResult,
  RosterResult,
  Shift,
  ShiftAssignment,
} from '../models/attendance.models';

/** Shifts and who works them (§25). */
@Injectable({ providedIn: 'root' })
export class ShiftService {
  private readonly api = inject(ApiService);

  list(includeInactive = false): Observable<ApiResponse<{ items: Shift[] }>> {
    return this.api.get<{ items: Shift[] }>('/hrms/shifts', { includeInactive });
  }
  create(body: ShiftInput): Observable<ApiResponse<Shift>> {
    return this.api.post<Shift>('/hrms/shifts', body);
  }
  update(id: string, body: ShiftInput): Observable<ApiResponse<Shift>> {
    return this.api.patch<Shift>(`/hrms/shifts/${id}`, body);
  }
  /** Retires rather than deletes — attendance rows still name the shift. */
  retire(id: string): Observable<ApiResponse<{ message: string }>> {
    return this.api.delete<{ message: string }>(`/hrms/shifts/${id}`);
  }

  assignments(employeeId: string): Observable<ApiResponse<{ items: ShiftAssignment[] }>> {
    return this.api.get<{ items: ShiftAssignment[] }>(`/hrms/employees/${employeeId}/shift-assignments`);
  }
  assign(body: AssignShiftInput): Observable<ApiResponse<ShiftAssignment>> {
    return this.api.post<ShiftAssignment>('/hrms/shifts/assign', body);
  }
}

/** The attendance register (§26–29). */
@Injectable({ providedIn: 'root' })
export class AttendanceService {
  private readonly api = inject(ApiService);

  sheet(params: { fromDate: string; toDate: string; departmentId?: string; employeeId?: string }): Observable<ApiResponse<AttendanceSheet>> {
    return this.api.get<AttendanceSheet>('/hrms/attendance/sheet', params as ApiQueryParams);
  }

  list(params: Record<string, unknown>): Observable<ApiResponse<{ items: AttendanceRecord[]; total: number; page: number; pageSize: number; totalPages: number }>> {
    return this.api.get('/hrms/attendance', params as ApiQueryParams);
  }

  /**
   * Marks one day. The status that comes back may differ from the one sent —
   * the server grades the day against its shift.
   */
  mark(body: MarkAttendanceInput): Observable<ApiResponse<AttendanceRecord>> {
    return this.api.post<AttendanceRecord>('/hrms/attendance', body);
  }

  /** Saves a sheet of edits; partial success is reported per entry. */
  markBulk(body: BulkMarkAttendanceInput): Observable<ApiResponse<BulkMarkResult>> {
    return this.api.post<BulkMarkResult>('/hrms/attendance/bulk', body);
  }

  generateRoster(body: GenerateRosterInput): Observable<ApiResponse<RosterResult>> {
    return this.api.post<RosterResult>('/hrms/attendance/roster', body);
  }

  periodLocks(): Observable<ApiResponse<{ items: AttendancePeriodLock[] }>> {
    return this.api.get<{ items: AttendancePeriodLock[] }>('/hrms/attendance/period-locks');
  }
  lockPeriod(body: LockAttendancePeriodInput): Observable<ApiResponse<AttendancePeriodLock>> {
    return this.api.post<AttendancePeriodLock>('/hrms/attendance/period-locks', body);
  }
  unlockPeriod(id: string): Observable<ApiResponse<AttendancePeriodLock>> {
    return this.api.delete<AttendancePeriodLock>(`/hrms/attendance/period-locks/${id}`);
  }

  corrections(status?: string): Observable<ApiResponse<{ items: AttendanceCorrection[] }>> {
    return this.api.get<{ items: AttendanceCorrection[] }>('/hrms/attendance/corrections', status ? { status } : {});
  }
  requestCorrection(body: CreateAttendanceCorrectionInput): Observable<ApiResponse<AttendanceCorrection>> {
    return this.api.post<AttendanceCorrection>('/hrms/attendance/corrections', body);
  }
  decideCorrection(id: string, body: DecideAttendanceCorrectionInput): Observable<ApiResponse<AttendanceCorrection>> {
    return this.api.post<AttendanceCorrection>(`/hrms/attendance/corrections/${id}`, body);
  }
}
