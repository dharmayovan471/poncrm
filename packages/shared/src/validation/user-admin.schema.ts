import { z } from 'zod';
import { emailSchema, strongPasswordSchema } from './auth.schema';

/**
 * Tenant user administration — creating users, editing them, and assigning
 * the roles that determine what they may do. Distinct from `auth.schema`,
 * which covers the user authenticating themselves.
 */

export const createTenantUserSchema = z.object({
  email: emailSchema,
  password: strongPasswordSchema,
  firstName: z.string().min(1, 'First name is required').max(100),
  lastName: z.string().min(1, 'Last name is required').max(100),
  phone: z.string().max(20).optional(),
  roleIds: z.array(z.string().uuid()).max(20).default([]),
});
export type CreateTenantUserInput = z.infer<typeof createTenantUserSchema>;

export const updateTenantUserSchema = z.object({
  firstName: z.string().min(1).max(100).optional(),
  lastName: z.string().min(1).max(100).optional(),
  phone: z.string().max(20).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateTenantUserInput = z.infer<typeof updateTenantUserSchema>;

/** Replaces a user's entire role set — the picker is a checklist, not a diff. */
export const setUserRolesSchema = z.object({
  roleIds: z.array(z.string().uuid()).max(20),
});
export type SetUserRolesInput = z.infer<typeof setUserRolesSchema>;

export const resetTenantUserPasswordSchema = z.object({
  password: strongPasswordSchema,
});
export type ResetTenantUserPasswordInput = z.infer<typeof resetTenantUserPasswordSchema>;

export const tenantUserListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  isActive: z.coerce.boolean().optional(),
  roleId: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(50),
});
export type TenantUserListQuery = z.infer<typeof tenantUserListQuerySchema>;
