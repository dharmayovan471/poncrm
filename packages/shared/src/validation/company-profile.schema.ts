import { z } from 'zod';

/**
 * The tenant's own letterhead — printed on every Quotation, Sale Order,
 * Invoice and Proposal via the COMPANY_HEADER template section. Distinct
 * from the platform-admin `updateTenant` (billing status, plan, limits):
 * this is the subset a tenant's own admin may edit about themselves.
 */
export const updateCompanyProfileSchema = z.object({
  companyName: z.string().min(1, 'Company name is required').max(255).optional(),
  legalName: z.string().max(255).optional(),
  tagline: z.string().max(255).optional(),
  email: z.string().email('Invalid email').max(255).optional(),
  mobile: z.string().max(20).optional(),
  landline: z.string().max(100).optional(),
  addressLine1: z.string().max(255).optional(),
  addressLine2: z.string().max(255).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  postalCode: z.string().max(20).optional(),
  taxGstNumber: z.string().max(50).optional(),
  panNumber: z.string().max(10).optional(),
  hsnCode: z.string().max(20).optional(),
  gemSellerId: z.string().max(50).optional(),
  logoUrl: z.string().max(1000).optional(),
});
export type UpdateCompanyProfileInput = z.infer<typeof updateCompanyProfileSchema>;
