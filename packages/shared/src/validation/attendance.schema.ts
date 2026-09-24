import { z } from 'zod';

export const ATTENDANCE_STATUSES = [
  'NOT_MARKED',
  'PRESENT',
  'HALF_DAY',
  'ABSENT',
  'WEEKLY_OFF',
  'HOLIDAY',
  'ON_LEAVE',
  'ON_OD',
] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const ATTENDANCE_SOURCES = ['SYSTEM', 'MANUAL', 'BIOMETRIC', 'MOBILE', 'IMPORT'] as const;
export type AttendanceSource = (typeof ATTENDANCE_SOURCES)[number];

export const ATTENDANCE_CORRECTION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type AttendanceCorrectionStatus = (typeof ATTENDANCE_CORRECTION_STATUSES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
/** 24-hour wall clock, e.g. "09:00" or "22:30". */
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM in 24-hour time');
/** Day of week, 0 = Sunday. */
const weekday = z.number().int().min(0).max(6);

/* ------------------------------- Shifts -------------------------------- */

export const shiftBodySchema = z
  .object({
    code: z.string().min(1, 'Code is required').max(50),
    name: z.string().min(1, 'Name is required').max(150),
    description: z.string().max(500).nullish(),

    startTime: clockTime,
    endTime: clockTime,
    breakMinutes: z.number().int().min(0).max(480).default(60),

    graceLateMinutes: z.number().int().min(0).max(240).default(10),
    graceEarlyMinutes: z.number().int().min(0).max(240).default(10),

    fullDayMinutes: z.number().int().min(1).max(1440).default(480),
    halfDayMinutes: z.number().int().min(1).max(1440).default(240),

    weeklyOffDays: z.array(weekday).max(7).default([0]),
    alternateOffDay: weekday.nullish(),
    /** Which occurrences of `alternateOffDay` in the month are off, e.g. [1, 3]. */
    alternateOffWeeks: z.array(z.number().int().min(1).max(5)).max(5).default([]),

    overtimeAfterMinutes: z.number().int().min(0).max(480).default(30),

    isDefault: z.boolean().default(false),
    isActive: z.boolean().default(true),
  })
  .superRefine((shift, ctx) => {
    if (shift.halfDayMinutes >= shift.fullDayMinutes) {
      ctx.addIssue({
        code: 'custom',
        path: ['halfDayMinutes'],
        message: 'The half-day threshold must be below the full-day threshold',
      });
    }
    // A shift that ends at the minute it starts has no duration at all; one that
    // ends earlier simply crosses midnight, which is legitimate.
    if (shift.startTime === shift.endTime) {
      ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'A shift cannot start and end at the same time' });
    }
    if (shift.alternateOffWeeks.length > 0 && shift.alternateOffDay === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['alternateOffDay'],
        message: 'Choose which day is off on those weeks',
      });
    }
  });

export const createShiftSchema = shiftBodySchema;
/** Partial edits go through the same object so the cross-field rules still run. */
export const updateShiftSchema = shiftBodySchema;

/* --------------------------- Shift assignment --------------------------- */

export const assignShiftSchema = z.object({
  employeeId: z.string().uuid(),
  shiftId: z.string().uuid(),
  /** The previous assignment closes the day before this date. */
  effectiveFrom: isoDate,
  remarks: z.string().max(500).nullish(),
});

/* ----------------------------- Attendance ------------------------------ */

export const generateRosterSchema = z
  .object({
    /** Left out to cover everyone with an active employment status. */
    employeeIds: z.array(z.string().uuid()).max(500).optional(),
    fromDate: isoDate,
    toDate: isoDate,
    /**
     * Re-running over days that already exist leaves them alone by default, so
     * generating a second time can never wipe attendance already marked.
     */
    overwriteUnmarked: z.boolean().default(false),
  })
  .superRefine((body, ctx) => {
    if (body.toDate < body.fromDate) {
      ctx.addIssue({ code: 'custom', path: ['toDate'], message: 'The end date cannot be before the start date' });
    }
    const days = (Date.parse(body.toDate) - Date.parse(body.fromDate)) / 86_400_000;
    if (days > 92) {
      ctx.addIssue({ code: 'custom', path: ['toDate'], message: 'Generate at most one quarter at a time' });
    }
  });

/**
 * One day for one employee.
 *
 * `checkIn`/`checkOut` are full timestamps rather than times, because a night
 * shift's check-out falls on the following date and a bare time could not say
 * which day it belonged to.
 */
export const markAttendanceSchema = z
  .object({
    employeeId: z.string().uuid(),
    attendanceDate: isoDate,
    status: z.enum(ATTENDANCE_STATUSES),
    checkIn: z.string().datetime({ offset: true }).nullish(),
    checkOut: z.string().datetime({ offset: true }).nullish(),
    source: z.enum(ATTENDANCE_SOURCES).default('MANUAL'),
    remarks: z.string().max(500).nullish(),
  })
  .superRefine((body, ctx) => {
    if (body.checkIn && body.checkOut && Date.parse(body.checkOut) <= Date.parse(body.checkIn)) {
      ctx.addIssue({ code: 'custom', path: ['checkOut'], message: 'Check-out must be after check-in' });
    }
    if (body.status === 'PRESENT' && !body.checkIn) {
      ctx.addIssue({ code: 'custom', path: ['checkIn'], message: 'A present day needs a check-in time' });
    }
  });

/** Marking a whole day-column or a whole employee-row in one call. */
export const bulkMarkAttendanceSchema = z.object({
  entries: z.array(markAttendanceSchema).min(1).max(500),
});

export const attendanceListQuerySchema = z.object({
  employeeId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  fromDate: isoDate.optional(),
  toDate: isoDate.optional(),
  status: z.enum(ATTENDANCE_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
});

/** The month grid: every employee down the side, every date across the top. */
export const attendanceSheetQuerySchema = z
  .object({
    fromDate: isoDate,
    toDate: isoDate,
    departmentId: z.string().uuid().optional(),
    employeeId: z.string().uuid().optional(),
  })
  .superRefine((q, ctx) => {
    if (q.toDate < q.fromDate) {
      ctx.addIssue({ code: 'custom', path: ['toDate'], message: 'The end date cannot be before the start date' });
    }
    const days = (Date.parse(q.toDate) - Date.parse(q.fromDate)) / 86_400_000;
    if (days > 40) {
      ctx.addIssue({ code: 'custom', path: ['toDate'], message: 'A sheet covers at most about a month' });
    }
  });

/* ----------------------------- Corrections ----------------------------- */

export const createAttendanceCorrectionSchema = z.object({
  attendanceId: z.string().uuid(),
  requestedStatus: z.enum(ATTENDANCE_STATUSES),
  requestedCheckIn: z.string().datetime({ offset: true }).nullish(),
  requestedCheckOut: z.string().datetime({ offset: true }).nullish(),
  reason: z.string().min(1, 'Say why the day needs changing').max(1000),
});

export const decideAttendanceCorrectionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  decisionRemarks: z.string().max(1000).nullish(),
});

/* --------------------------- Period locking ---------------------------- */

export const lockAttendancePeriodSchema = z
  .object({
    periodStart: isoDate,
    periodEnd: isoDate,
    remarks: z.string().max(500).nullish(),
  })
  .superRefine((body, ctx) => {
    if (body.periodEnd < body.periodStart) {
      ctx.addIssue({ code: 'custom', path: ['periodEnd'], message: 'The end date cannot be before the start date' });
    }
  });

export type ShiftInput = z.infer<typeof createShiftSchema>;
export type AssignShiftInput = z.infer<typeof assignShiftSchema>;
export type GenerateRosterInput = z.infer<typeof generateRosterSchema>;
export type MarkAttendanceInput = z.infer<typeof markAttendanceSchema>;
export type BulkMarkAttendanceInput = z.infer<typeof bulkMarkAttendanceSchema>;
export type AttendanceListQuery = z.infer<typeof attendanceListQuerySchema>;
export type AttendanceSheetQuery = z.infer<typeof attendanceSheetQuerySchema>;
export type CreateAttendanceCorrectionInput = z.infer<typeof createAttendanceCorrectionSchema>;
export type DecideAttendanceCorrectionInput = z.infer<typeof decideAttendanceCorrectionSchema>;
export type LockAttendancePeriodInput = z.infer<typeof lockAttendancePeriodSchema>;
