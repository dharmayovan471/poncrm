import { z } from 'zod';
import { postalCode } from './customer.schema';

export const createCustomerDivisionSchema = z.object({
  customerId: z.string().uuid('Select a customer'),
  divisionCode: z.string().min(1, 'Division code is required').max(20),
  divisionName: z.string().min(1, 'Division name is required').max(150),
  divisionType: z.string().max(50).optional(),
  addressLine1: z.string().max(255).optional(),
  city: z.string().max(100).optional(),
  district: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  postalCode,
  countryId: z.string().uuid().optional(),
  stateId: z.string().uuid().optional(),
  districtId: z.string().uuid().optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  formattedAddress: z.string().max(2000).optional(),
  placeId: z.string().max(255).optional(),
  contactNumber: z.string().max(20).optional(),
  email: z.string().max(255).email('Invalid email format').optional().or(z.literal('')),
  isActive: z.boolean().default(true),
});
export type CreateCustomerDivisionInput = z.infer<typeof createCustomerDivisionSchema>;

export const updateCustomerDivisionSchema = createCustomerDivisionSchema.partial();
export type UpdateCustomerDivisionInput = z.infer<typeof updateCustomerDivisionSchema>;

export const customerDivisionListQuerySchema = z.object({
  customerId: z.string().uuid('Select a customer'),
  search: z.string().max(255).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(50),
});
export type CustomerDivisionListQuery = z.infer<typeof customerDivisionListQuerySchema>;
