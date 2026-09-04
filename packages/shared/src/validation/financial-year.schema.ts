import { z } from 'zod';

export const createFinancialYearSchema = z.object({
  name: z.string().min(1, 'Financial year name is required').max(50),
  description: z.string().min(1, 'Description is required').max(20),
  startDate: z.string().min(1, 'Start date is required'),
  endDate: z.string().min(1, 'End date is required'),
  isCurrent: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export type CreateFinancialYearInput = z.infer<typeof createFinancialYearSchema>;

export const updateFinancialYearSchema = z.object({
  name: z.string().min(1).max(50).optional(),
  description: z.string().min(1).max(20).optional(),
  startDate: z.string().min(1).optional(),
  endDate: z.string().min(1).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateFinancialYearInput = z.infer<typeof updateFinancialYearSchema>;

export const financialYearListQuerySchema = z.object({
  search: z.string().max(100).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(50),
});
export type FinancialYearListQuery = z.infer<typeof financialYearListQuerySchema>;
