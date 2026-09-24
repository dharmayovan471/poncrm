import { z } from 'zod';
import { FOLLOWUP_STATUSES, FOLLOWUP_TYPES } from '../constants/lead';
import { CUSTOMER_STATUSES, gstNumber, panNumber, postalCode } from './customer.schema';
import { CUSTOMER_CATEGORIES } from './crm-master.schema';
import { FEASIBILITY_STATUSES } from './product-requirement.schema';

/**
 * Query strings carry an array as CSV ("id1,id2,id3") — there is no native
 * array syntax in a GET request the way there is in a JSON body. Accepts a
 * bare array too, so the same schema also validates a JSON-body caller.
 */
const csvUuidArray = () =>
  z.preprocess((v) => {
    if (v === undefined || v === null || v === '') return undefined;
    const parts = Array.isArray(v) ? v : String(v).split(',');
    const ids = parts.map((p) => String(p).trim()).filter(Boolean);
    return ids.length ? ids : undefined;
  }, z.array(z.string().uuid()).max(100).optional());

/** A division implies its customer — this is the one cross-field rule Zod itself can check. */
function divisionImpliesCustomer(v: { customerId?: string; divisionId?: string }) {
  return !v.divisionId || Boolean(v.customerId);
}

const leadFields = z.object({
  leadName: z.string().min(1, 'Lead name is required').max(150),
  /**
   * Manual override for the tenant's auto-numbering series — blank (the
   * default) means "assign the next one automatically". A supplied value is
   * trimmed and must be unique per tenant; the service layer enforces
   * uniqueness atomically via the DB's own unique index (see
   * `conflictFromLeadNumberViolation` in `lead.service.ts`), not just this
   * shape check, since a length/format check alone cannot close a race
   * between two concurrent manual entries.
   */
  leadNumber: z.string().trim().max(30).optional(),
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
  /**
   * How this lead relates to a customer: brand-new business, a lapsed
   * customer being re-approached, or a new enquiry from one we already sell
   * to. Required on create (an empty string is preprocessed to `undefined`
   * so it hits Zod's own required check with a clean message, rather than
   * an "invalid enum value" one); optional on update only because
   * `updateLeadSchema` makes every field optional generically — a lead that
   * predates this field can still be edited without forcing a backfill in
   * the same request. Shared verbatim with `opportunities` so dashboard
   * counts never disagree — see `CUSTOMER_CATEGORIES`.
   */
  customerCategory: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(CUSTOMER_CATEGORIES, { error: 'Customer Type is required' }),
  ),
  divisionId: z.string().uuid().optional(),
  /**
   * Classification by master row. The tenant owns these lists, so the client
   * sends an id and the server checks it belongs to the tenant.
   */
  leadSourceId: z.string().uuid().optional(),
  leadStatusId: z.string().uuid().optional(),
  leadStageId: z.string().uuid().optional(),
  leadTemperatureId: z.string().uuid().optional(),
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
  leadSourceId: z.string().uuid().optional(),
  territoryId: z.string().uuid().optional(),
  salesTeamId: z.string().uuid().optional(),
  industryId: z.string().uuid().optional(),
  /** CRM Product a Lead has a requirement line for. */
  productId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  divisionId: z.string().uuid().optional(),
  /** The shared new/ex/repeat classification — see `CUSTOMER_CATEGORIES`. */
  customerCategory: z.enum(CUSTOMER_CATEGORIES).optional(),
  /**
   * Filter by what a status means rather than which row it is. `PIPELINE`
   * is not a real behaviour a status row carries — it means "not Lost, not
   * Converted", the exact condition the dashboard's own Pipeline Value KPI is
   * summed over, so that card's drill-down can show precisely the leads that
   * make up the figure it displays.
   */
  behaviour: z.enum(['OPEN', 'QUALIFIED', 'CONVERTED', 'LOST', 'UNQUALIFIED', 'PIPELINE']).optional(),
  /**
   * Has a PENDING follow-up matching this window — each value names exactly
   * one dashboard tile, so a click always shows precisely the leads that made
   * up the number clicked:
   *   today       — due today
   *   overdue     — due before today, still pending
   *   dueOrOverdue — today or earlier (the KPI strip's combined "Follow-ups Due")
   *   upcoming    — due after today
   *   completed   — already completed (respects the normal date-range filter, not "today")
   */
  followUpFilter: z.enum(['today', 'overdue', 'dueOrOverdue', 'upcoming', 'completed']).optional(),
  assignedTo: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  /** What `dateFrom`/`dateTo` filter against — the lead's own creation, or a follow-up scheduled in that window. */
  dateBasis: z.enum(['CREATED', 'FOLLOW_UP']).optional(),

  /** A substring match against the lead's own company name only — narrower than `search`, which also matches contacts, mobile, email and requirement lines. */
  companyName: z.string().max(255).optional(),
  /** The linked Customer's own type/status — leads with no linked Customer never match either. */
  customerTypeIds: csvUuidArray(),
  customerStatus: z.enum(CUSTOMER_STATUSES).optional(),
  /** Multi-select variants of `divisionId`/`assignedTo` above — both accepted; a single id set alongside its plural is ANDed, which is unusual but not wrong. */
  divisionIds: csvUuidArray(),
  /** A named contact on the lead (`contacts.leadId`), not the free-text `contactPerson` column. */
  contactPersonIds: csvUuidArray(),
  assignedToIds: csvUuidArray(),

  /** The requirement line(s) a lead carries — Product Type is the broad filter, `productId` above the specific one. */
  productTypeIds: csvUuidArray(),
  requirementStatus: z.enum(FEASIBILITY_STATUSES).optional(),

  followUpStatus: z.enum(FOLLOWUP_STATUSES).optional(),
  followUpType: z.enum(FOLLOWUP_TYPES).optional(),
  /** Who the follow-up itself is assigned to — may differ from the lead's own `assignedTo`. */
  followUpAssignedTo: z.string().uuid().optional(),
  /** Has a PENDING follow-up on exactly this date. */
  nextFollowUpDate: z.string().optional(),
  /** Has at least one PENDING follow-up whose date has already passed. Independent of `followUpStatus`. */
  overdueFollowUpsOnly: z.coerce.boolean().optional(),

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
