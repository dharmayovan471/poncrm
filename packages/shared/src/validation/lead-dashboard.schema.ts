import { z } from 'zod';
import { FOLLOWUP_STATUSES, FOLLOWUP_TYPES } from '../constants/lead';
import { CUSTOMER_STATUSES } from './customer.schema';
import { FEASIBILITY_STATUSES } from './product-requirement.schema';

/**
 * `dateFrom`/`dateTo` are validated as real calendar dates rather than passed
 * through as bare strings — same rationale as `md-dashboard.schema.ts`'s
 * `isoDate`: an unparseable string would otherwise reach `new Date(...)`
 * downstream and surface as a raw driver error instead of a 422.
 */
const isoDate = z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), { message: 'Must be a valid date' });

/** Mirrors `csvUuidArray()` in `lead.schema.ts` — kept as its own copy rather than a shared import so this file has no dependency on the Lead List schema. */
const csvUuidArray = () =>
  z.preprocess((v) => {
    if (v === undefined || v === null || v === '') return undefined;
    const parts = Array.isArray(v) ? v : String(v).split(',');
    const ids = parts.map((p) => String(p).trim()).filter(Boolean);
    return ids.length ? ids : undefined;
  }, z.array(z.string().uuid()).max(100).optional());

export const leadDashboardQuerySchema = z.object({
  dateFrom: isoDate.optional(),
  dateTo: isoDate.optional(),
  /** What the date range filters against — see `LeadListQuery.dateBasis`. Absent (or any other value) behaves as `CREATED`. */
  dateBasis: z.enum(['CREATED', 'FOLLOW_UP']).optional(),

  assignedTo: z.string().uuid().optional(),
  assignedToIds: csvUuidArray(),
  salesTeamId: z.string().uuid().optional(),
  leadSourceId: z.string().uuid().optional(),
  industryId: z.string().uuid().optional(),
  leadStatusId: z.string().uuid().optional(),
  leadTemperatureId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  divisionId: z.string().uuid().optional(),
  divisionIds: csvUuidArray(),

  search: z.string().max(255).optional(),
  companyName: z.string().max(255).optional(),
  customerTypeIds: csvUuidArray(),
  customerStatus: z.enum(CUSTOMER_STATUSES).optional(),
  contactPersonIds: csvUuidArray(),

  productTypeIds: csvUuidArray(),
  productId: z.string().uuid().optional(),
  requirementStatus: z.enum(FEASIBILITY_STATUSES).optional(),

  followUpStatus: z.enum(FOLLOWUP_STATUSES).optional(),
  followUpType: z.enum(FOLLOWUP_TYPES).optional(),
  followUpAssignedTo: z.string().uuid().optional(),
  nextFollowUpDate: z.string().optional(),
  overdueFollowUpsOnly: z.coerce.boolean().optional(),
});
export type LeadDashboardQuery = z.infer<typeof leadDashboardQuerySchema>;
