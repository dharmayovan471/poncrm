import { z } from 'zod';
import { emailSchema, strongPasswordSchema } from './auth.schema';
import { TENANT_STATUSES } from '../constants/tenant-status';
import { BUSINESS_TYPES } from '../constants/business-type';
import { TENANT_MODULES } from '../constants/tenant-modules';

export const createTenantSchema = z.object({
  companyName: z.string().min(1, 'Company name is required').max(255),
  legalName: z.string().max(255).optional(),
  email: emailSchema,
  mobile: z.string().max(20).optional(),
  addressLine1: z.string().max(255).optional(),
  addressLine2: z.string().max(255).optional(),
  country: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  city: z.string().max(100).optional(),
  postalCode: z.string().max(20).optional(),
  taxGstNumber: z.string().max(50).optional(),
  currency: z.string().max(10).default('INR'),
  timezone: z.string().max(50).default('Asia/Kolkata'),
  subscriptionPlanId: z.string().uuid('Invalid subscription plan'),
  subscriptionStartDate: z.string().min(1, 'Start date is required'),
  subscriptionExpiryDate: z.string().min(1, 'Expiry date is required'),
  logoUrl: z.string().url().max(1000).optional(),
  primaryContactName: z.string().max(150).optional(),
  primaryContactEmail: emailSchema.optional(),
  primaryContactPhone: z.string().max(20).optional(),
  maxUsers: z.number().int().positive().max(100000).default(10),
  adminEmail: emailSchema,
  adminFirstName: z.string().min(1, 'Admin first name is required').max(100),
  adminLastName: z.string().min(1, 'Admin last name is required').max(100),
});
export type CreateTenantInput = z.infer<typeof createTenantSchema>;

export const updateTenantSchema = createTenantSchema
  .omit({ adminEmail: true, adminFirstName: true, adminLastName: true })
  .partial();
export type UpdateTenantInput = z.infer<typeof updateTenantSchema>;

export const assignPlanSchema = z.object({
  subscriptionPlanId: z.string().uuid('Invalid subscription plan'),
  subscriptionStartDate: z.string().min(1),
  subscriptionExpiryDate: z.string().min(1),
});
export type AssignPlanInput = z.infer<typeof assignPlanSchema>;

export const changeTenantStatusSchema = z.object({
  status: z.enum(TENANT_STATUSES),
  reason: z.string().max(500).optional(),
});
export type ChangeTenantStatusInput = z.infer<typeof changeTenantStatusSchema>;

export const manageModulesSchema = z.object({
  enabledModules: z.array(z.enum(TENANT_MODULES)).max(TENANT_MODULES.length),
});
export type ManageModulesInput = z.infer<typeof manageModulesSchema>;

export const manageLimitsSchema = z.object({
  maxUsers: z.number().int().positive().max(100000),
});
export type ManageLimitsInput = z.infer<typeof manageLimitsSchema>;

/**
 * Tenant-admin self-service, distinct from platform-level tenant updates:
 * changing this only ever adds/removes which Warehouse Types the UI offers
 * going forward — the service layer must warn (never silently hide) when
 * warehouses of a type being dropped already exist.
 */
export const updateBusinessTypeSchema = z.object({
  businessType: z.enum(BUSINESS_TYPES),
  /** Required once the service has reported existing warehouses would be affected — an explicit "yes, I understand" for the second call. */
  confirmed: z.boolean().default(false),
});
export type UpdateBusinessTypeInput = z.infer<typeof updateBusinessTypeSchema>;

export const setTenantAdminPasswordSchema = z.object({
  password: strongPasswordSchema,
});
export type SetTenantAdminPasswordInput = z.infer<typeof setTenantAdminPasswordSchema>;

export const tenantListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(TENANT_STATUSES).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['companyName', 'createdAt', 'status', 'tenantCode']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type TenantListQuery = z.infer<typeof tenantListQuerySchema>;
