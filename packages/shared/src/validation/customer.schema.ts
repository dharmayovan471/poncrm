import { z } from 'zod';

export const CUSTOMER_STATUSES = ['ACTIVE', 'INACTIVE', 'BLOCKED'] as const;
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];

/**
 * 2-digit state code + 10-char PAN + entity code + 'Z' + checksum — the
 * standard GSTIN shape. Exported so Lead reuses the exact same validator
 * rather than redefining it — one GST/PAN/postal-code shape for the app.
 */
export const gstNumber = z
  .string()
  .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, 'Please enter a valid GST number.')
  .optional()
  .or(z.literal(''));

export const panNumber = z
  .string()
  .regex(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, 'Please enter a valid PAN number.')
  .optional()
  .or(z.literal(''));

/** Loose on purpose — postal code formats vary by country; this rejects obvious junk, not enforces one country's shape. */
export const postalCode = z.string().max(20).regex(/^[A-Za-z0-9\- ]{3,20}$/, 'Invalid postal code').optional().or(z.literal(''));
const latitude = z.number().min(-90).max(90).optional();
const longitude = z.number().min(-180).max(180).optional();

export const createCustomerSchema = z.object({
  /**
   * Left blank to auto-generate from the tenant's number series; a supplied
   * value must be unique per tenant, enforced atomically by the DB's own
   * unique index (see `conflictFromUniqueViolation` in `customer.service.ts`)
   * since a shape check alone cannot close a race between two concurrent
   * manual entries. Editable on update too — blank there means "leave the
   * existing code alone", not "clear it".
   */
  customerCode: z.string().trim().max(30).optional(),
  customerName: z.string().min(1, 'Customer name is required').max(255),
  legalName: z.string().max(255).optional(),
  tradeName: z.string().max(255).optional(),
  /** Left blank to auto-suggest from the customer name; must be unique within the tenant if set. */
  shortCode: z.string().max(20).optional(),

  customerTypeId: z.string().uuid().optional(),
  industryId: z.string().uuid().optional(),
  /** Government / Private / Export — who is ultimately paying. */
  originId: z.string().uuid().optional(),
  /** The unit or segment inside that origin, finer-grained than industry. */
  sectorId: z.string().uuid().optional(),
  companyName: z.string().max(255).optional(),

  email: z.string().max(255).email('Invalid email format').optional().or(z.literal('')),
  mobile: z.string().max(20).optional(),
  phone: z.string().max(20).optional(),
  website: z.string().max(255).optional(),
  taxNumber: z.string().max(50).optional(),
  gstNumber,
  panNumber,

  // Contact Address
  addressLine1: z.string().max(255).optional(),
  addressLine2: z.string().max(255).optional(),
  city: z.string().max(100).optional(),
  district: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  postalCode,
  countryId: z.string().uuid().optional(),
  stateId: z.string().uuid().optional(),
  addressContactNumber: z.string().max(20).optional(),
  addressEmail: z.string().max(255).email('Invalid email format').optional().or(z.literal('')),
  latitude,
  longitude,
  formattedAddress: z.string().max(1000).optional(),
  placeId: z.string().max(255).optional(),

  // Factory Address — independently editable even after "Same as Contact Address" copies it once.
  factoryAddressLine1: z.string().max(255).optional(),
  factoryAddressLine2: z.string().max(255).optional(),
  factoryCity: z.string().max(100).optional(),
  factoryDistrict: z.string().max(100).optional(),
  factoryCountryId: z.string().uuid().optional(),
  factoryStateId: z.string().uuid().optional(),
  factoryPostalCode: postalCode,
  factoryContactNumber: z.string().max(20).optional(),
  factoryEmail: z.string().max(255).email('Invalid email format').optional().or(z.literal('')),
  factoryLatitude: latitude,
  factoryLongitude: longitude,
  factoryFormattedAddress: z.string().max(1000).optional(),
  factoryPlaceId: z.string().max(255).optional(),

  territoryId: z.string().uuid().optional(),
  assignedTo: z.string().uuid().optional(),

  paymentTermId: z.string().uuid().optional(),
  currencyId: z.string().uuid().optional(),
  creditLimit: z.number().min(0, 'Credit limit cannot be negative').optional(),
  /**
   * The price list this account buys on. Empty string clears it, putting them
   * back on the tenant's default list — without that, an assignment could
   * never be undone through the form.
   */
  priceListId: z.string().uuid().optional().or(z.literal('')),

  status: z.enum(CUSTOMER_STATUSES).default('ACTIVE'),
  remarks: z.string().max(2000).optional(),
  /** Bypasses the duplicate warning when the user has confirmed it is a distinct account. */
  confirmDuplicate: z.boolean().optional(),
});
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = createCustomerSchema.omit({ confirmDuplicate: true }).partial();
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;

export const customerListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(CUSTOMER_STATUSES).optional(),
  customerTypeId: z.string().uuid().optional(),
  industryId: z.string().uuid().optional(),
  territoryId: z.string().uuid().optional(),
  assignedTo: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(20),
  sortBy: z.enum(['customerName', 'customerCode', 'createdAt', 'status']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type CustomerListQuery = z.infer<typeof customerListQuerySchema>;

export const CONTACT_ROLES = ['GENERAL', 'COMMERCIAL', 'TECHNICAL'] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number];

export const PREFERRED_CONTACT_METHODS = ['PHONE', 'EMAIL', 'WHATSAPP'] as const;
export type PreferredContactMethod = (typeof PREFERRED_CONTACT_METHODS)[number];

/** Exactly one parent — a contact belongs to a customer, a lead, or an opportunity, never more than one. */
function exactlyOneContactParent(v: { customerId?: string; leadId?: string; opportunityId?: string }) {
  return [v.customerId, v.leadId, v.opportunityId].filter(Boolean).length === 1;
}

export const createContactSchema = z
  .object({
    customerId: z.string().uuid().optional(),
    leadId: z.string().uuid().optional(),
    opportunityId: z.string().uuid().optional(),
    /** Narrows a customer contact to one division — only meaningful alongside `customerId`, never `leadId` (checked below). */
    divisionId: z.string().uuid().optional(),
    contactName: z.string().min(1, 'Contact name is required').max(150),
    designation: z.string().max(100).optional(),
    department: z.string().max(100).optional(),
    contactRole: z.enum(CONTACT_ROLES).default('GENERAL'),
    email: z.string().max(255).email('Invalid email format').optional().or(z.literal('')),
    mobile: z.string().max(20).optional(),
    alternateMobile: z.string().max(20).optional(),
    whatsappNumber: z.string().max(20).optional(),
    preferredContactMethod: z.enum(PREFERRED_CONTACT_METHODS).optional(),
    birthday: z.string().optional(),
    isPrimary: z.boolean().default(false),
    isActive: z.boolean().default(true),
    notes: z.string().max(2000).optional(),
  })
  .refine(exactlyOneContactParent, { message: 'A contact belongs to exactly one customer, lead or opportunity', path: ['customerId'] })
  .refine((v) => !v.divisionId || Boolean(v.customerId), { message: 'A division-scoped contact must belong to a customer', path: ['divisionId'] });
export type CreateContactInput = z.infer<typeof createContactSchema>;

/** The owning parent cannot change — moving a person is a delete plus a create. */
export const updateContactSchema = z.object({
  contactName: z.string().min(1).max(150).optional(),
  designation: z.string().max(100).optional(),
  department: z.string().max(100).optional(),
  contactRole: z.enum(CONTACT_ROLES).optional(),
  email: z.string().max(255).email('Invalid email format').optional().or(z.literal('')),
  mobile: z.string().max(20).optional(),
  alternateMobile: z.string().max(20).optional(),
  whatsappNumber: z.string().max(20).optional(),
  preferredContactMethod: z.enum(PREFERRED_CONTACT_METHODS).optional(),
  birthday: z.string().optional(),
  isPrimary: z.boolean().optional(),
  isActive: z.boolean().optional(),
  notes: z.string().max(2000).optional(),
});
export type UpdateContactInput = z.infer<typeof updateContactSchema>;

export const contactListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  customerId: z.string().uuid().optional(),
  leadId: z.string().uuid().optional(),
  opportunityId: z.string().uuid().optional(),
  divisionId: z.string().uuid().optional(),
  contactRole: z.enum(CONTACT_ROLES).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(20),
  sortBy: z.enum(['contactName', 'createdAt']).default('contactName'),
  sortDir: z.enum(['asc', 'desc']).default('asc'),
});
export type ContactListQuery = z.infer<typeof contactListQuerySchema>;

export const BANK_ACCOUNT_TYPES = ['SAVINGS', 'CURRENT', 'OTHER'] as const;
export type BankAccountType = (typeof BANK_ACCOUNT_TYPES)[number];

export const createBankDetailSchema = z.object({
  customerId: z.string().uuid('Select a customer'),
  bankName: z.string().min(1, 'Bank name is required').max(150),
  branch: z.string().max(150).optional(),
  accountName: z.string().max(150).optional(),
  accountNumber: z.string().min(1, 'Account number is required').max(50),
  ifsc: z.string().max(20).optional(),
  swift: z.string().max(20).optional(),
  accountType: z.enum(BANK_ACCOUNT_TYPES).default('CURRENT'),
  upi: z.string().max(100).optional(),
  isPrimary: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export type CreateBankDetailInput = z.infer<typeof createBankDetailSchema>;

export const updateBankDetailSchema = createBankDetailSchema.omit({ customerId: true }).partial();
export type UpdateBankDetailInput = z.infer<typeof updateBankDetailSchema>;

/** Turning a won lead into an account. */
export const convertLeadToCustomerSchema = z.object({
  customerCode: z.string().max(30).optional(),
  customerTypeId: z.string().uuid().optional(),
  creditLimit: z.number().min(0).optional(),
  paymentTermId: z.string().uuid().optional(),
  /** Also create a contact from the lead's contact person. */
  createContact: z.boolean().default(true),
});
export type ConvertLeadToCustomerInput = z.infer<typeof convertLeadToCustomerSchema>;
