import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  date,
  index,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { countries, districts, states } from './geo.schema';
import { costCenters } from './finance.schema';
import {
  bankAccountTypes,
  designations,
  documentTypes,
  employeeCategories,
  employeeTypes,
  employmentStatuses,
  employmentTypes,
  exitReasons,
  grades,
  joiningTypes,
} from './hrms.schema';
import { branches, departments, locations } from './org-structure.schema';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

export const employeeGenderEnum = pgEnum('employee_gender', ['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']);
export const employeeMaritalStatusEnum = pgEnum('employee_marital_status', ['SINGLE', 'MARRIED', 'OTHER']);
/** IN_PROGRESS until every onboarding step (Personal/Employment/Bank/Documents/Salary) is complete and activateEmployee() is called. */
export const employeeOnboardingStatusEnum = pgEnum('employee_onboarding_status', ['IN_PROGRESS', 'ACTIVE']);
export const documentVerificationStatusEnum = pgEnum('employee_document_verification_status', ['PENDING', 'VERIFIED', 'REJECTED']);

/**
 * The core HR employee record — deliberately separate from `users` (a pure
 * login identity: email/password/permissions). `userId` is nullable because
 * an employee can exist (onboarding, exited) without ever having a login;
 * where it IS set, that's what ESS self-scoping keys off.
 */
export const employees = pgTable(
  'employees',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeCode: varchar('employee_code', { length: 30 }).notNull(),
    userId: uuid('user_id').references(() => users.id),

    /* Personal */
    firstName: varchar('first_name', { length: 100 }).notNull(),
    middleName: varchar('middle_name', { length: 100 }),
    lastName: varchar('last_name', { length: 100 }),
    displayName: varchar('display_name', { length: 200 }),
    /** Required on several state Shops & Establishments payslip formats (e.g. Tamil Nadu Form-T) — otherwise unused. */
    fatherName: varchar('father_name', { length: 200 }),
    photoUrl: varchar('photo_url', { length: 1024 }),
    dateOfBirth: date('date_of_birth'),
    gender: employeeGenderEnum('gender'),
    maritalStatus: employeeMaritalStatusEnum('marital_status'),
    nationality: varchar('nationality', { length: 100 }),
    personalEmail: varchar('personal_email', { length: 255 }),
    officialEmail: varchar('official_email', { length: 255 }),
    mobile: varchar('mobile', { length: 20 }),
    alternateMobile: varchar('alternate_mobile', { length: 20 }),
    /** Nullable and never required — §9: "do not make sensitive personal fields mandatory unless required by configured business rules." */
    bloodGroup: varchar('blood_group', { length: 10 }),
    addressLine1: varchar('address_line1', { length: 255 }),
    countryId: uuid('country_id').references(() => countries.id),
    stateId: uuid('state_id').references(() => states.id),
    districtId: uuid('district_id').references(() => districts.id),
    postalCode: varchar('postal_code', { length: 20 }),

    /** Permanent address, kept separate from the current-address block above — `permanentSameAsCurrent` lets the UI collapse the second form when they match instead of duplicating data entry. */
    permanentSameAsCurrent: boolean('permanent_same_as_current').default(true).notNull(),
    permanentAddressLine1: varchar('permanent_address_line1', { length: 255 }),
    permanentCountryId: uuid('permanent_country_id').references(() => countries.id),
    permanentStateId: uuid('permanent_state_id').references(() => states.id),
    permanentDistrictId: uuid('permanent_district_id').references(() => districts.id),
    permanentPostalCode: varchar('permanent_postal_code', { length: 20 }),

    /** Comma-separated day codes (SUN, MON, ...) — the days this employee is not expected to be marked present. Read by attendance/payroll's week-off day count, not by a separate roster table (no shift/roster master exists yet). */
    weeklyOff: varchar('weekly_off', { length: 50 }),

    /*
     * Statutory identifiers (spec §35, §38).
     *
     * Needed by the payslip and by the PF, ESI and TDS returns. Nullable
     * because an employee can be hired and paid before their numbers come
     * through — the payroll run reports a missing one as a warning rather than
     * refusing to pay anybody.
     */
    /** Permanent Account Number, for TDS. */
    panNumber: varchar('pan_number', { length: 20 }),
    /** Universal Account Number, for provident fund. */
    uanNumber: varchar('uan_number', { length: 30 }),
    /** Insured Person number, for ESI. */
    esicNumber: varchar('esic_number', { length: 30 }),
    /** Stored as-is (same precedent as bank account number); masked at the API response layer by default, same pattern as `employeeBankAccounts.accountNumber`. */
    aadhaarNumber: varchar('aadhaar_number', { length: 20 }),

    /* Employment / organization */
    employeeTypeId: uuid('employee_type_id').references(() => employeeTypes.id),
    employeeCategoryId: uuid('employee_category_id').references(() => employeeCategories.id),
    employmentTypeId: uuid('employment_type_id').references(() => employmentTypes.id),
    departmentId: uuid('department_id').references(() => departments.id),
    designationId: uuid('designation_id').references(() => designations.id),
    gradeId: uuid('grade_id').references(() => grades.id),
    branchId: uuid('branch_id').references(() => branches.id),
    locationId: uuid('location_id').references(() => locations.id),
    costCenterId: uuid('cost_center_id').references(() => costCenters.id),
    /** Self-FK — direct-reports scoping (Phase 2 manager access) reads this. */
    reportingManagerId: uuid('reporting_manager_id').references((): AnyPgColumn => employees.id),
    hrManagerId: uuid('hr_manager_id').references((): AnyPgColumn => employees.id),
    joiningTypeId: uuid('joining_type_id').references(() => joiningTypes.id),
    /** Business logic reads `employmentStatuses.behaviour`, never this label — same convention as leads' statusId/behaviour split. */
    employmentStatusId: uuid('employment_status_id').references(() => employmentStatuses.id),

    joiningDate: date('joining_date').notNull(),
    confirmationDate: date('confirmation_date'),
    probationPeriodDays: numeric('probation_period_days', { precision: 5, scale: 0 }),
    noticePeriodDays: numeric('notice_period_days', { precision: 5, scale: 0 }),
    exitDate: date('exit_date'),
    exitReasonId: uuid('exit_reason_id').references(() => exitReasons.id),

    onboardingStatus: employeeOnboardingStatusEnum('onboarding_status').default('IN_PROGRESS').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('employees_tenant_id_idx').on(table.tenantId),
    uniqueIndex('employees_tenant_code_idx')
      .on(table.tenantId, table.employeeCode)
      .where(sql`deleted_at is null`),
    /** At most one active employee record per login — enforced so ESS self-scoping never has to pick between duplicates. */
    uniqueIndex('employees_tenant_user_idx')
      .on(table.tenantId, table.userId)
      .where(sql`user_id is not null and deleted_at is null`),
    index('employees_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('employees_tenant_branch_idx').on(table.tenantId, table.branchId),
    index('employees_tenant_manager_idx').on(table.tenantId, table.reportingManagerId),
  ],
);

export const employeeBankAccounts = pgTable(
  'employee_bank_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id, { onDelete: 'cascade' }),
    bankName: varchar('bank_name', { length: 150 }),
    accountHolderName: varchar('account_holder_name', { length: 150 }),
    /** Stored as-is (matches this codebase's existing customer/supplier bank-field precedent); masked at the API response layer by default — see employee.service.ts. */
    accountNumber: varchar('account_number', { length: 50 }).notNull(),
    ifsc: varchar('ifsc', { length: 20 }),
    branch: varchar('branch', { length: 150 }),
    accountTypeId: uuid('account_type_id').references(() => bankAccountTypes.id),
    isPrimary: boolean('is_primary').default(true).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('employee_bank_accounts_tenant_id_idx').on(table.tenantId),
    index('employee_bank_accounts_employee_idx').on(table.employeeId),
  ],
);

export const employeeEmergencyContacts = pgTable(
  'employee_emergency_contacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 150 }).notNull(),
    relationship: varchar('relationship', { length: 100 }),
    phone: varchar('phone', { length: 20 }),
    alternatePhone: varchar('alternate_phone', { length: 20 }),
    address: varchar('address', { length: 500 }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('employee_emergency_contacts_tenant_id_idx').on(table.tenantId),
    index('employee_emergency_contacts_employee_idx').on(table.employeeId),
  ],
);

/**
 * Employee Documents — deliberately its own table rather than an extension of
 * `attachments` (product-requirements.schema.ts): that table's scope enum is a
 * fixed 3-way (COMMON/PRODUCT/QUESTION_ANSWER) with hardcoded FK columns per
 * scope, and has no documentType/expiryDate concept this table needs. Reuses
 * the same S3 flow (s3-storage.service.ts) as `attachments`, just its own
 * metadata shape. `status` (Valid/Expiring Soon/Expired) is computed from
 * `expiryDate` at read time, never stored, so it can't drift out of date.
 */
export const employeeDocuments = pgTable(
  'employee_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id, { onDelete: 'cascade' }),
    documentTypeId: uuid('document_type_id').references(() => documentTypes.id),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 150 }),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }),
    /** Null until the upload completes — same two-phase pattern as `attachments.storageKey`. */
    storageKey: varchar('storage_key', { length: 1024 }),
    issueDate: date('issue_date'),
    expiryDate: date('expiry_date'),
    uploadedBy: uuid('uploaded_by'),
    verificationStatus: documentVerificationStatusEnum('verification_status').default('PENDING').notNull(),
    verifiedBy: uuid('verified_by'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('employee_documents_tenant_id_idx').on(table.tenantId),
    index('employee_documents_employee_idx').on(table.employeeId),
    index('employee_documents_tenant_expiry_idx').on(table.tenantId, table.expiryDate),
  ],
);

/**
 * Append-only HR-readable timeline — distinct from `audit_logs` (technical,
 * system-wide, every entity). This is specifically what Employee 360's
 * "Activity"/timeline tab reads. `eventType` is a free string, not an enum
 * (mirrors `notifications.type`'s convention): Phase 1 writes only 'JOINED'
 * and 'ONBOARDING_STEP_COMPLETED'; Phases 2-5 append their own event types
 * with zero schema change.
 */
export const employeeHistory = pgTable(
  'employee_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id, { onDelete: 'cascade' }),
    eventType: varchar('event_type', { length: 50 }).notNull(),
    description: varchar('description', { length: 500 }),
    effectiveDate: date('effective_date'),
    oldValue: jsonb('old_value'),
    newValue: jsonb('new_value'),
    recordedBy: uuid('recorded_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('employee_history_tenant_id_idx').on(table.tenantId),
    index('employee_history_employee_idx').on(table.employeeId, table.createdAt),
  ],
);
