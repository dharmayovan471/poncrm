import { z } from 'zod';
import { SUPPLIER_STATUSES } from '../constants/purchase';

/**
 * Loose by design: GST/VAT formats differ per jurisdiction, so this only
 * rejects obvious junk (length + charset) rather than hard-coding one
 * country's checksum rule.
 */
const taxNumber = z
  .string()
  .max(30)
  .regex(/^[A-Za-z0-9-]+$/, 'Tax number may only contain letters, digits and hyphens');

const mobile = z
  .string()
  .max(20)
  .regex(/^[+]?[\d\s()-]{6,20}$/, 'Invalid mobile number');

export const createSupplierSchema = z.object({
  // Basic
  supplierCode: z.string().min(1, 'Supplier code is required').max(30),
  supplierName: z.string().min(1, 'Supplier name is required').max(200),
  supplierTypeId: z.string().uuid().optional(),
  supplierCategoryId: z.string().uuid().optional(),
  contactPerson: z.string().max(150).optional(),
  email: z.string().max(255).email('Invalid email format').optional().or(z.literal('')),
  mobile: mobile.optional().or(z.literal('')),
  alternateMobile: mobile.optional().or(z.literal('')),
  website: z.string().max(255).url('Invalid website URL').optional().or(z.literal('')),

  // Address
  addressLine1: z.string().max(255).optional(),
  addressLine2: z.string().max(255).optional(),
  country: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  city: z.string().max(100).optional(),
  postalCode: z.string().max(20).optional(),

  // Tax
  gstNumber: taxNumber.optional().or(z.literal('')),
  panNumber: taxNumber.optional().or(z.literal('')),
  taxCategory: z.string().max(50).optional(),

  // Commercial
  currency: z.string().length(3, 'Use a 3-letter currency code').optional(),
  paymentTerms: z.string().max(50).optional(),
  creditDays: z.number().int().min(0, 'Credit days cannot be negative').max(365).optional(),
  creditLimit: z.number().min(0, 'Credit limit cannot be negative').optional(),
  priceList: z.string().max(100).optional(),

  // Bank
  bankName: z.string().max(150).optional(),
  bankAccountNumber: z.string().max(50).optional(),
  bankIfscSwift: z.string().max(30).optional(),
  bankBranch: z.string().max(150).optional(),

  status: z.enum(SUPPLIER_STATUSES).default('ACTIVE'),
  remarks: z.string().max(2000).optional(),

  /** Set by the client to proceed past a soft duplicate-name/GST warning. */
  confirmDuplicate: z.boolean().optional(),
});
export type CreateSupplierInput = z.infer<typeof createSupplierSchema>;

export const updateSupplierSchema = createSupplierSchema.omit({ confirmDuplicate: true }).partial();
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;

export const supplierListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(SUPPLIER_STATUSES).optional(),
  supplierTypeId: z.string().uuid().optional(),
  supplierCategoryId: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['supplierName', 'supplierCode', 'createdAt', 'status']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type SupplierListQuery = z.infer<typeof supplierListQuerySchema>;
