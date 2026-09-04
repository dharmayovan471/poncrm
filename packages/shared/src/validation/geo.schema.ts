import { z } from 'zod';

export const countryListQuerySchema = z.object({
  search: z.string().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(300).default(50),
});
export type CountryListQuery = z.infer<typeof countryListQuerySchema>;

export const stateListQuerySchema = z.object({
  countryId: z.string().uuid().optional(),
  search: z.string().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(300).default(100),
});
export type StateListQuery = z.infer<typeof stateListQuerySchema>;

export const districtListQuerySchema = z.object({
  stateId: z.string().uuid().optional(),
  search: z.string().max(100).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(300).default(100),
});
export type DistrictListQuery = z.infer<typeof districtListQuerySchema>;

export const createDistrictSchema = z.object({
  stateId: z.string().uuid('Select a state'),
  name: z.string().min(1, 'District name is required').max(150),
  isActive: z.boolean().default(true),
});
export type CreateDistrictInput = z.infer<typeof createDistrictSchema>;

export const updateDistrictSchema = z.object({
  name: z.string().min(1, 'District name is required').max(150).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateDistrictInput = z.infer<typeof updateDistrictSchema>;
