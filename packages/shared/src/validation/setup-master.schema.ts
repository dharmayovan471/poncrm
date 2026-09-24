import { z } from 'zod';

/* ------------------------------- Logistics ------------------------------- */

export const createDriverSchema = z.object({
  name: z.string().min(1, 'Name is required').max(150),
  licenseNumber: z.string().max(50).optional(),
  phone: z.string().max(20).optional(),
  isActive: z.boolean().default(true),
});
export type CreateDriverInput = z.infer<typeof createDriverSchema>;
export const updateDriverSchema = createDriverSchema.partial();
export type UpdateDriverInput = z.infer<typeof updateDriverSchema>;

export const createVehicleSchema = z.object({
  vehicleNumber: z.string().min(1, 'Vehicle number is required').max(30),
  vehicleTypeId: z.string().uuid().optional(),
  capacity: z.number().min(0, 'Capacity cannot be negative').optional(),
  driverId: z.string().uuid().optional(),
  isActive: z.boolean().default(true),
});
export type CreateVehicleInput = z.infer<typeof createVehicleSchema>;
export const updateVehicleSchema = createVehicleSchema.partial();
export type UpdateVehicleInput = z.infer<typeof updateVehicleSchema>;

export const createTransporterSchema = z.object({
  code: z.string().min(1, 'Code is required').max(30),
  name: z.string().min(1, 'Name is required').max(150),
  contactPerson: z.string().max(150).optional(),
  phone: z.string().max(20).optional(),
  email: z.string().max(255).email('Invalid email format').optional().or(z.literal('')),
  addressLine1: z.string().max(255).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  postalCode: z.string().max(20).optional(),
  isActive: z.boolean().default(true),
});
export type CreateTransporterInput = z.infer<typeof createTransporterSchema>;
export const updateTransporterSchema = createTransporterSchema.partial();
export type UpdateTransporterInput = z.infer<typeof updateTransporterSchema>;

/* ----------------------------------- HRMS ---------------------------------- */

export const createHolidaySchema = z.object({
  name: z.string().min(1, 'Name is required').max(150),
  holidayDate: z.string().min(1, 'Date is required'),
  isRecurringYearly: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export type CreateHolidayInput = z.infer<typeof createHolidaySchema>;
export const updateHolidaySchema = createHolidaySchema.partial();
export type UpdateHolidayInput = z.infer<typeof updateHolidaySchema>;

export const SALARY_COMPONENT_TYPES = ['EARNING', 'DEDUCTION'] as const;
export const createSalaryComponentSchema = z.object({
  code: z.string().min(1, 'Code is required').max(30),
  name: z.string().min(1, 'Name is required').max(150),
  componentType: z.enum(SALARY_COMPONENT_TYPES),
  /*
   * Payroll behaviour of the component (spec §20). These are defaults a salary
   * structure copies when the component is added to it — editing them here never
   * rewrites a structure that is already active.
   */
  /** Company cost paid on top of gross, e.g. the employer PF share. */
  isEmployerContribution: z.boolean().default(false),
  /** Computed by the statutory engine rather than typed into a structure. */
  isStatutory: z.boolean().default(false),
  /** Counts toward the wage base PF / ESI are calculated on. */
  partOfPfWages: z.boolean().default(false),
  partOfEsiWages: z.boolean().default(false),
  /** Reduced proportionally by loss of pay. Fixed reimbursements usually are not. */
  proRataOnLop: z.boolean().default(true),
  /** Forms part of taxable income for TDS. */
  isTaxable: z.boolean().default(true),
  /** Order on the payslip, so Basic precedes HRA regardless of insertion order. */
  displayOrder: z.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
});
export type CreateSalaryComponentInput = z.infer<typeof createSalaryComponentSchema>;
export const updateSalaryComponentSchema = createSalaryComponentSchema.partial();
export type UpdateSalaryComponentInput = z.infer<typeof updateSalaryComponentSchema>;

/* --------------------------------- Finance --------------------------------- */

export const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
export const createChartOfAccountSchema = z.object({
  code: z.string().min(1, 'Code is required').max(30),
  name: z.string().min(1, 'Name is required').max(150),
  accountGroupId: z.string().uuid().optional(),
  parentId: z.string().uuid().optional(),
  accountType: z.enum(ACCOUNT_TYPES),
  isActive: z.boolean().default(true),
});
export type CreateChartOfAccountInput = z.infer<typeof createChartOfAccountSchema>;
export const updateChartOfAccountSchema = createChartOfAccountSchema.partial();
export type UpdateChartOfAccountInput = z.infer<typeof updateChartOfAccountSchema>;

export const createTdsRateSchema = z.object({
  code: z.string().min(1, 'Code is required').max(30),
  name: z.string().min(1, 'Name is required').max(150),
  section: z.string().max(20).optional(),
  ratePercent: z.number().min(0).max(100, 'Rate cannot exceed 100%').default(0),
  isActive: z.boolean().default(true),
});
export type CreateTdsRateInput = z.infer<typeof createTdsRateSchema>;
export const updateTdsRateSchema = createTdsRateSchema.partial();
export type UpdateTdsRateInput = z.infer<typeof updateTdsRateSchema>;

export const createBankSchema = z.object({
  code: z.string().min(1, 'Code is required').max(30),
  name: z.string().min(1, 'Name is required').max(150),
  isActive: z.boolean().default(true),
});
export type CreateBankInput = z.infer<typeof createBankSchema>;
export const updateBankSchema = createBankSchema.partial();
export type UpdateBankInput = z.infer<typeof updateBankSchema>;

export const createBankAccountSchema = z.object({
  bankId: z.string().uuid('Select a bank'),
  accountNumber: z.string().min(1, 'Account number is required').max(50),
  ifsc: z.string().max(20).optional(),
  branch: z.string().max(150).optional(),
  isActive: z.boolean().default(true),
});
export type CreateBankAccountInput = z.infer<typeof createBankAccountSchema>;
export const updateBankAccountSchema = createBankAccountSchema.partial();
export type UpdateBankAccountInput = z.infer<typeof updateBankAccountSchema>;

/* ----------------------------- Administration ------------------------------ */

export const createApprovalWorkflowRuleSchema = z.object({
  module: z.string().min(1, 'Module is required').max(50),
  documentType: z.string().min(1, 'Document type is required').max(50),
  level: z.number().int().min(1, 'Level must be at least 1'),
  approverRoleId: z.string().uuid().optional(),
  minAmount: z.number().min(0).optional(),
  maxAmount: z.number().min(0).optional(),
  condition: z.string().max(2000).optional(),
  isActive: z.boolean().default(true),
});
export type CreateApprovalWorkflowRuleInput = z.infer<typeof createApprovalWorkflowRuleSchema>;
export const updateApprovalWorkflowRuleSchema = createApprovalWorkflowRuleSchema.partial();
export type UpdateApprovalWorkflowRuleInput = z.infer<typeof updateApprovalWorkflowRuleSchema>;

export const TEMPLATE_TYPES = ['EMAIL', 'SMS', 'WHATSAPP', 'NOTIFICATION'] as const;
export const createTemplateSchema = z.object({
  type: z.enum(TEMPLATE_TYPES),
  name: z.string().min(1, 'Name is required').max(150),
  subject: z.string().max(255).optional(),
  body: z.string().min(1, 'Body is required'),
  variables: z.array(z.string().max(60)).default([]),
  isActive: z.boolean().default(true),
});
export type CreateTemplateInput = z.infer<typeof createTemplateSchema>;
export const updateTemplateSchema = createTemplateSchema.partial();
export type UpdateTemplateInput = z.infer<typeof updateTemplateSchema>;

/* ---------------------------------- Shared ---------------------------------- */

export const setLastVisitedStepSchema = z.object({
  step: z.string().min(1).max(50),
});
export type SetLastVisitedStepInput = z.infer<typeof setLastVisitedStepSchema>;

export const setupMasterListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});
export type SetupMasterListQuery = z.infer<typeof setupMasterListQuerySchema>;
