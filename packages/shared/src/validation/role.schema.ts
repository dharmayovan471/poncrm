import { z } from 'zod';

const roleCode = z
  .string()
  .min(1, 'Code is required')
  .max(50, 'Code cannot exceed 50 characters')
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Use letters, numbers, hyphens and underscores only')
  .transform((value) => value.toUpperCase());

export const createRoleSchema = z.object({
  code: roleCode,
  name: z.string().min(1, 'Name is required').max(100),
});
export type CreateRoleInput = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = z.object({
  name: z.string().min(1).max(100),
});
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;

/**
 * Replaces a role's entire permission set in one call rather than adding or
 * removing one code at a time — a permission matrix in the UI edits a whole
 * grid of checkboxes at once, and a set of individual toggle calls could
 * partially apply if one failed midway.
 */
export const setRolePermissionsSchema = z.object({
  permissionCodes: z.array(z.string()).max(300),
});
export type SetRolePermissionsInput = z.infer<typeof setRolePermissionsSchema>;

export const roleListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(50),
});
export type RoleListQuery = z.infer<typeof roleListQuerySchema>;
