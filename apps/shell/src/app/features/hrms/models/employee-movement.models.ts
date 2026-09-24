import type { EmployeeMovementType } from '@pon/shared';

export interface EmployeeMovement {
  id: string;
  documentNumber: string;
  employeeId: string;
  employeeCode: string;
  employeeFirstName: string;
  employeeLastName: string | null;
  movementType: EmployeeMovementType;
  effectiveDate: string;
  fromDesignationId: string | null;
  toDesignationId: string | null;
  fromDesignationName: string | null;
  toDesignationName: string | null;
  fromGradeId: string | null;
  toGradeId: string | null;
  fromGradeName: string | null;
  toGradeName: string | null;
  fromDepartmentId: string | null;
  toDepartmentId: string | null;
  fromDepartmentName: string | null;
  toDepartmentName: string | null;
  fromBranchId: string | null;
  toBranchId: string | null;
  fromBranchName: string | null;
  toBranchName: string | null;
  fromReportingManagerId: string | null;
  toReportingManagerId: string | null;
  fromManagerFirstName: string | null;
  fromManagerLastName: string | null;
  toManagerFirstName: string | null;
  toManagerLastName: string | null;
  remarks: string | null;
  createdAt: string;
}
