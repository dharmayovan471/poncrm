import { z } from 'zod';

export const EMPLOYEE_MOVEMENT_TYPES = [
  'PROMOTION',
  'TRANSFER',
  'DESIGNATION_CHANGE',
  'GRADE_CHANGE',
  'DEPARTMENT_CHANGE',
  'REPORTING_CHANGE',
  'OTHER',
] as const;
export type EmployeeMovementType = (typeof EMPLOYEE_MOVEMENT_TYPES)[number];

export const EMPLOYEE_MOVEMENT_TYPE_LABELS: Record<EmployeeMovementType, string> = {
  PROMOTION: 'Promotion',
  TRANSFER: 'Transfer',
  DESIGNATION_CHANGE: 'Designation Change',
  GRADE_CHANGE: 'Grade Change',
  DEPARTMENT_CHANGE: 'Department Change',
  REPORTING_CHANGE: 'Reporting Change',
  OTHER: 'Other',
};

/**
 * Records an applied change to an employee's designation, grade, department,
 * branch or reporting manager. At least one `to*` field must be supplied —
 * a movement with nothing changed is not a movement.
 */
export const createEmployeeMovementSchema = z
  .object({
    employeeId: z.string().uuid('Select an employee'),
    movementType: z.enum(EMPLOYEE_MOVEMENT_TYPES),
    effectiveDate: z.string().min(1, 'Effective date is required'),
    toDesignationId: z.string().uuid().optional(),
    toGradeId: z.string().uuid().optional(),
    toDepartmentId: z.string().uuid().optional(),
    toBranchId: z.string().uuid().optional(),
    toReportingManagerId: z.string().uuid().optional(),
    remarks: z.string().max(1000).optional(),
  })
  .refine(
    (v) => v.toDesignationId || v.toGradeId || v.toDepartmentId || v.toBranchId || v.toReportingManagerId,
    { message: 'Change at least one of designation, grade, department, branch or reporting manager', path: ['toDesignationId'] },
  );
export type CreateEmployeeMovementInput = z.infer<typeof createEmployeeMovementSchema>;

export const employeeMovementListQuerySchema = z.object({
  employeeId: z.string().uuid().optional(),
  movementType: z.enum(EMPLOYEE_MOVEMENT_TYPES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type EmployeeMovementListQuery = z.infer<typeof employeeMovementListQuerySchema>;
