import { z } from 'zod';

export const emailSchema = z
  .string()
  .min(1, 'Email is required')
  .max(255, 'Email must be at most 255 characters')
  .email('Invalid email format');

export const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .regex(/[a-z]/, 'Password must contain a lowercase letter')
  .regex(/[A-Z]/, 'Password must contain an uppercase letter')
  .regex(/[0-9]/, 'Password must contain a number')
  .regex(/[^A-Za-z0-9]/, 'Password must contain a special character');

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const tenantLoginSchema = z.object({
  tenantCode: z.string().min(1, 'Business code is required').max(30),
  email: emailSchema,
  password: z.string().min(1, 'Password is required'),
});
export type TenantLoginInput = z.infer<typeof tenantLoginSchema>;

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Reset token is required'),
  password: strongPasswordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
