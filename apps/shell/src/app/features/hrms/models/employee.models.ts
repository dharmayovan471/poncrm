import type { EmployeeGender, EmployeeMaritalStatus, EmploymentBehaviour } from '@pon/shared';

export interface Employee {
  id: string;
  employeeCode: string;
  userId: string | null;

  firstName: string;
  middleName: string | null;
  lastName: string | null;
  fatherName: string | null;
  displayName: string | null;
  photoUrl: string | null;
  dateOfBirth: string | null;
  gender: EmployeeGender | null;
  maritalStatus: EmployeeMaritalStatus | null;
  nationality: string | null;
  personalEmail: string | null;
  officialEmail: string | null;
  mobile: string | null;
  alternateMobile: string | null;
  bloodGroup: string | null;
  addressLine1: string | null;
  countryId: string | null;
  stateId: string | null;
  districtId: string | null;
  postalCode: string | null;

  permanentSameAsCurrent: boolean;
  permanentAddressLine1: string | null;
  permanentCountryId: string | null;
  permanentStateId: string | null;
  permanentDistrictId: string | null;
  permanentPostalCode: string | null;

  weeklyOff: string | null;

  panNumber: string | null;
  uanNumber: string | null;
  esicNumber: string | null;
  /** Masked (e.g. `********1234`) in every list/detail response — never sent in full by the API. */
  aadhaarNumber: string | null;

  employeeTypeId: string | null;
  employeeCategoryId: string | null;
  employmentTypeId: string | null;
  departmentId: string | null;
  designationId: string | null;
  gradeId: string | null;
  branchId: string | null;
  locationId: string | null;
  costCenterId: string | null;
  reportingManagerId: string | null;
  hrManagerId: string | null;
  joiningTypeId: string | null;
  employmentStatusId: string | null;

  joiningDate: string;
  confirmationDate: string | null;
  probationPeriodDays: string | null;
  noticePeriodDays: string | null;
  exitDate: string | null;
  exitReasonId: string | null;

  onboardingStatus: 'IN_PROGRESS' | 'ACTIVE';
  isActive: boolean;
  createdAt: string;
  updatedAt: string;

  // Joined labels (list/detail responses only)
  departmentName?: string | null;
  designationName?: string | null;
  gradeName?: string | null;
  branchName?: string | null;
  locationName?: string | null;
  employmentStatusName?: string | null;
  employmentBehaviour?: EmploymentBehaviour | null;
}

export interface EmployeeBankAccount {
  id: string;
  employeeId: string;
  bankName: string | null;
  accountHolderName: string | null;
  accountNumber: string;
  ifsc: string | null;
  branch: string | null;
  accountTypeId: string | null;
  accountTypeName?: string | null;
  isPrimary: boolean;
}

export interface EmployeeEmergencyContact {
  id: string;
  employeeId: string;
  name: string;
  relationship: string | null;
  phone: string | null;
  alternatePhone: string | null;
  address: string | null;
}

export type EmployeeDocumentStatus = 'VALID' | 'EXPIRING_SOON' | 'EXPIRED';
export type DocumentVerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';

export interface EmployeeDocument {
  id: string;
  employeeId: string;
  documentTypeId: string | null;
  documentTypeName?: string | null;
  fileName: string;
  mimeType: string | null;
  fileSizeBytes: number | null;
  issueDate: string | null;
  expiryDate: string | null;
  status: EmployeeDocumentStatus | null;
  verificationStatus: DocumentVerificationStatus;
  verifiedBy: string | null;
  verifiedByName?: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

export interface EmployeeHistoryEntry {
  id: string;
  eventType: string;
  description: string | null;
  effectiveDate: string | null;
  createdAt: string;
}

export interface OnboardingStep {
  key: 'personal' | 'employment' | 'bank' | 'documents' | 'salary';
  label: string;
  complete: boolean;
}

export interface OnboardingProgress {
  steps: OnboardingStep[];
  percent: number;
  onboardingStatus: 'IN_PROGRESS' | 'ACTIVE';
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  description: string | null;
  addressLine1: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  isActive: boolean;
  createdAt: string;
}
