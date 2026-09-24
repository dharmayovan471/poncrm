import { z } from 'zod';
import { postalCode } from './customer.schema';

export const EMPLOYEE_GENDERS = ['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY'] as const;
export type EmployeeGender = (typeof EMPLOYEE_GENDERS)[number];

export const EMPLOYEE_MARITAL_STATUSES = ['SINGLE', 'MARRIED', 'OTHER'] as const;
export type EmployeeMaritalStatus = (typeof EMPLOYEE_MARITAL_STATUSES)[number];

/** Mirrors `employmentStatuses.behaviour` in the schema — what the application branches on, never the tenant-editable label. */
export const EMPLOYMENT_BEHAVIOURS = ['PROBATION', 'ACTIVE', 'NOTICE', 'EXITED', 'INACTIVE'] as const;
export type EmploymentBehaviour = (typeof EMPLOYMENT_BEHAVIOURS)[number];

export const createEmployeeSchema = z.object({
  /** Left blank to auto-generate from the tenant's number series (EMP-00001). */
  employeeCode: z.string().max(30).optional(),
  userId: z.string().uuid().optional(),

  // Personal
  firstName: z.string().min(1, 'First name is required').max(100),
  middleName: z.string().max(100).optional(),
  lastName: z.string().max(100).optional(),
  /** Required on several state Shops & Establishments payslip formats (e.g. Tamil Nadu Form-T) — otherwise unused. */
  fatherName: z.string().max(200).optional(),
  displayName: z.string().max(200).optional(),
  dateOfBirth: z.string().optional(),
  gender: z.enum(EMPLOYEE_GENDERS).optional(),
  maritalStatus: z.enum(EMPLOYEE_MARITAL_STATUSES).optional(),
  nationality: z.string().max(100).optional(),
  personalEmail: z.string().max(255).email('Invalid email format').optional().or(z.literal('')),
  officialEmail: z.string().max(255).email('Invalid email format').optional().or(z.literal('')),
  mobile: z.string().max(20).optional(),
  alternateMobile: z.string().max(20).optional(),
  bloodGroup: z.string().max(10).optional(),
  addressLine1: z.string().max(255).optional(),
  countryId: z.string().uuid().optional(),
  stateId: z.string().uuid().optional(),
  districtId: z.string().uuid().optional(),
  postalCode,

  // Permanent address — collapsed in the UI when permanentSameAsCurrent is true.
  permanentSameAsCurrent: z.boolean().optional(),
  permanentAddressLine1: z.string().max(255).optional(),
  permanentCountryId: z.string().uuid().optional(),
  permanentStateId: z.string().uuid().optional(),
  permanentDistrictId: z.string().uuid().optional(),
  permanentPostalCode: z.string().max(20).optional(),

  /** Comma-separated day codes, e.g. "SUN" or "SAT,SUN". */
  weeklyOff: z.string().max(50).optional(),

  // Statutory — nullable everywhere they are read (payroll, payslip); an
  // employee can be hired and paid before these numbers come through.
  panNumber: z.string().max(20).optional(),
  uanNumber: z.string().max(30).optional(),
  esicNumber: z.string().max(30).optional(),
  aadhaarNumber: z.string().max(20).optional(),

  // Employment / organization
  employeeTypeId: z.string().uuid().optional(),
  employeeCategoryId: z.string().uuid().optional(),
  employmentTypeId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  designationId: z.string().uuid().optional(),
  gradeId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  costCenterId: z.string().uuid().optional(),
  reportingManagerId: z.string().uuid().optional(),
  hrManagerId: z.string().uuid().optional(),
  joiningTypeId: z.string().uuid().optional(),
  employmentStatusId: z.string().uuid().optional(),

  joiningDate: z.string().min(1, 'Joining date is required'),
  confirmationDate: z.string().optional(),
  probationPeriodDays: z.coerce.number().int().min(0).optional(),
  noticePeriodDays: z.coerce.number().int().min(0).optional(),
  exitDate: z.string().optional(),
  exitReasonId: z.string().uuid().optional(),
});
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;

export const updateEmployeeSchema = createEmployeeSchema.omit({ employeeCode: true }).partial();
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;

/** A self-inflicted exit date before the join date makes no sense — §64's explicit validation example. */
export function validateExitAfterJoining(v: { joiningDate?: string; exitDate?: string }): boolean {
  if (!v.joiningDate || !v.exitDate) return true;
  return new Date(v.exitDate).getTime() >= new Date(v.joiningDate).getTime();
}

export const employeeListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  departmentId: z.string().uuid().optional(),
  designationId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  gradeId: z.string().uuid().optional(),
  employeeTypeId: z.string().uuid().optional(),
  employeeCategoryId: z.string().uuid().optional(),
  employmentStatusId: z.string().uuid().optional(),
  gender: z.enum(EMPLOYEE_GENDERS).optional(),
  employmentBehaviour: z.enum(EMPLOYMENT_BEHAVIOURS).optional(),
  reportingManagerId: z.string().uuid().optional(),
  /** Inclusive joining-date range filter. */
  joiningDateFrom: z.string().optional(),
  joiningDateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(20),
  sortBy: z.enum(['displayName', 'employeeCode', 'joiningDate', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type EmployeeListQuery = z.infer<typeof employeeListQuerySchema>;

export const bulkUpdateEmployeeSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, 'Select at least one employee').max(200, 'At most 200 employees at a time'),
  patch: updateEmployeeSchema,
});
export type BulkUpdateEmployeeInput = z.infer<typeof bulkUpdateEmployeeSchema>;

export const BANK_ACCOUNT_HOLDER_TYPES = ['SAVINGS', 'CURRENT', 'OTHER'] as const;

export const createEmployeeBankAccountSchema = z.object({
  bankName: z.string().max(150).optional(),
  accountHolderName: z.string().max(150).optional(),
  accountNumber: z.string().min(1, 'Account number is required').max(50),
  ifsc: z.string().max(20).optional(),
  branch: z.string().max(150).optional(),
  accountTypeId: z.string().uuid().optional(),
  isPrimary: z.boolean().default(true),
});
export type CreateEmployeeBankAccountInput = z.infer<typeof createEmployeeBankAccountSchema>;
export const updateEmployeeBankAccountSchema = createEmployeeBankAccountSchema.partial();
export type UpdateEmployeeBankAccountInput = z.infer<typeof updateEmployeeBankAccountSchema>;

export const createEmployeeEmergencyContactSchema = z.object({
  name: z.string().min(1, 'Name is required').max(150),
  relationship: z.string().max(100).optional(),
  phone: z.string().max(20).optional(),
  alternatePhone: z.string().max(20).optional(),
  address: z.string().max(500).optional(),
});
export type CreateEmployeeEmergencyContactInput = z.infer<typeof createEmployeeEmergencyContactSchema>;
export const updateEmployeeEmergencyContactSchema = createEmployeeEmergencyContactSchema.partial();
export type UpdateEmployeeEmergencyContactInput = z.infer<typeof updateEmployeeEmergencyContactSchema>;

export const registerEmployeeDocumentSchema = z.object({
  documentTypeId: z.string().uuid().optional(),
  fileName: z.string().min(1).max(255),
  mimeType: z.string().max(150).optional(),
  fileSizeBytes: z.number().int().min(0).optional(),
  issueDate: z.string().optional(),
  expiryDate: z.string().optional(),
});
export type RegisterEmployeeDocumentInput = z.infer<typeof registerEmployeeDocumentSchema>;

export const DOCUMENT_VERIFICATION_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'] as const;
export type DocumentVerificationStatus = (typeof DOCUMENT_VERIFICATION_STATUSES)[number];

export const verifyEmployeeDocumentSchema = z.object({
  verificationStatus: z.enum(['VERIFIED', 'REJECTED']),
});
export type VerifyEmployeeDocumentInput = z.infer<typeof verifyEmployeeDocumentSchema>;

export const createBranchSchema = z.object({
  code: z.string().min(1, 'Branch code is required').max(30),
  name: z.string().min(1, 'Branch name is required').max(150),
  description: z.string().max(500).optional(),
  addressLine1: z.string().max(255).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  postalCode,
  isActive: z.boolean().default(true),
});
export type CreateBranchInput = z.infer<typeof createBranchSchema>;
export const updateBranchSchema = createBranchSchema.partial();
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;

export const createDepartmentSchema = z.object({
  code: z.string().max(30).optional(),
  name: z.string().min(1, 'Department name is required').max(150),
  description: z.string().max(500).optional(),
  isActive: z.boolean().default(true),
});
export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;
export const updateDepartmentSchema = createDepartmentSchema.partial();
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;
