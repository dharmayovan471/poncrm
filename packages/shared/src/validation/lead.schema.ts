import { z } from 'zod';
import { LEAD_PRIORITIES } from '../constants/lead';
import { gstNumber, panNumber, postalCode } from './customer.schema';

/** A division implies its customer — this is the one cross-field rule Zod itself can check. */
function divisionImpliesCustomer(v: { customerId?: string; divisionId?: string }) {
  return !v.divisionId || Boolean(v.customerId);
}

const leadFields = z.object({
  leadName: z.string().min(1, 'Lead name is required').max(150),
  companyName: z.string().max(255).optional(),
  contactPerson: z.string().max(150).optional(),
  email: z.string().max(255).email('Invalid email format').optional().or(z.literal('')),
  mobile: z.string().max(20).optional(),
  alternateMobile: z.string().max(20).optional(),
  /**
   * An existing Customer this lead came in against, and which of that
   * customer's Divisions. Both optional — a brand-new prospect has no
   * existing Customer to pick. Whether `divisionId` is actually *required*
   * once a Customer with divisions is selected is a service-layer check
   * (it needs to look up the customer's divisions, which a Zod schema can't
   * do) — this schema only enforces that a division implies its customer.
   */
  customerId: z.string().uuid().optional(),
  divisionId: z.string().uuid().optional(),
  /**
   * Classification by master row. The tenant owns these lists, so the client
   * sends an id and the server checks it belongs to the tenant.
   */
  leadSourceId: z.string().uuid().optional(),
  leadStatusId: z.string().uuid().optional(),
  leadStageId: z.string().uuid().optional(),
  leadTemperatureId: z.string().uuid().optional(),
  priority: z.enum(LEAD_PRIORITIES).optional(),
  industryId: z.string().uuid().optional(),
  territoryId: z.string().uuid().optional(),
  salesTeamId: z.string().uuid().optional(),
  assignedTo: z.string().uuid().optional(),
  productInterest: z.string().max(255).optional(),
  expectedValue: z.number().nonnegative().optional(),
  expectedClosingDate: z.string().optional(),
  addressLine1: z.string().max(255).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  gstNumber,
  panNumber,
  district: z.string().max(100).optional(),
  postalCode,
  countryId: z.string().uuid().optional(),
  stateId: z.string().uuid().optional(),
  districtId: z.string().uuid().optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  formattedAddress: z.string().max(2000).optional(),
  placeId: z.string().max(255).optional(),
  remarks: z.string().max(2000).optional(),
});

export const createLeadSchema = leadFields
  .extend({ confirmDuplicate: z.boolean().optional() })
  .refine(divisionImpliesCustomer, { message: 'Select a customer for this division', path: ['customerId'] });
export type CreateLeadInput = z.infer<typeof createLeadSchema>;

export const updateLeadSchema = leadFields
  .partial()
  .extend({ confirmDuplicate: z.boolean().optional() })
  .refine(divisionImpliesCustomer, {
    message: 'Select a customer for this division',
    path: ['customerId'],
  });
export type UpdateLeadInput = z.infer<typeof updateLeadSchema>;

export const assignLeadSchema = z.object({
  assignedTo: z.string().uuid('Invalid user'),
});
export type AssignLeadInput = z.infer<typeof assignLeadSchema>;

export const qualifyLeadSchema = z.object({
  qualificationNotes: z.string().max(2000).optional(),
});
export type QualifyLeadInput = z.infer<typeof qualifyLeadSchema>;

export const convertLeadSchema = z.object({
  convertedValue: z.number().nonnegative().optional(),
  convertedNotes: z.string().max(2000).optional(),
});
export type ConvertLeadInput = z.infer<typeof convertLeadSchema>;

export const markLeadLostSchema = z.object({
  /** A master row, so lost-reason analysis groups reliably. */
  lostReasonId: z.string().uuid('Select a reason').optional(),
  /** Kept for the free-text detail behind the categorised reason. */
  lostReason: z.string().max(255).optional(),
  remarks: z.string().max(2000).optional(),
}).refine((v) => !!v.lostReasonId || !!v.lostReason, {
  message: 'Select a reason',
  path: ['lostReasonId'],
});
export type MarkLeadLostInput = z.infer<typeof markLeadLostSchema>;

export const leadListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  leadStatusId: z.string().uuid().optional(),
  leadStageId: z.string().uuid().optional(),
  leadTemperatureId: z.string().uuid().optional(),
  priority: z.enum(LEAD_PRIORITIES).optional(),
  leadSourceId: z.string().uuid().optional(),
  territoryId: z.string().uuid().optional(),
  salesTeamId: z.string().uuid().optional(),
  industryId: z.string().uuid().optional(),
  /** CRM Product a Lead has a requirement line for. */
  productId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  divisionId: z.string().uuid().optional(),
  /** Filter by what a status means rather than which row it is. */
  behaviour: z.enum(['OPEN', 'QUALIFIED', 'CONVERTED', 'LOST', 'UNQUALIFIED']).optional(),
  /** Has a PENDING follow-up due today / already overdue — the "Follow-up Today"/"Overdue" quick views. */
  followUpFilter: z.enum(['today', 'overdue']).optional(),
  assignedTo: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['leadName', 'createdAt', 'status', 'temperature', 'expectedClosingDate']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type LeadListQuery = z.infer<typeof leadListQuerySchema>;

/** The bulk-action bar's "Change Status / Change Priority / Assign Owner" — one id list, one patch, applied to each via the same `updateLead` every single-lead edit already goes through (no parallel bulk-specific business rule). */
export const bulkUpdateLeadSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, 'Select at least one lead').max(200, 'At most 200 leads at a time'),
  patch: updateLeadSchema,
});
export type BulkUpdateLeadInput = z.infer<typeof bulkUpdateLeadSchema>;
