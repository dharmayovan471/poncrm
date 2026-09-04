import { z } from 'zod';

/**
 * `dateFrom`/`dateTo` are validated as real calendar dates rather than passed
 * through as bare strings — same rationale as `md-dashboard.schema.ts`'s
 * `isoDate`: an unparseable string would otherwise reach `new Date(...)`
 * downstream and surface as a raw driver error instead of a 422.
 */
const isoDate = z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), { message: 'Must be a valid date' });

export const leadDashboardQuerySchema = z.object({
  dateFrom: isoDate.optional(),
  dateTo: isoDate.optional(),
  assignedTo: z.string().uuid().optional(),
  salesTeamId: z.string().uuid().optional(),
  leadSourceId: z.string().uuid().optional(),
  industryId: z.string().uuid().optional(),
  leadStatusId: z.string().uuid().optional(),
  leadTemperatureId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  divisionId: z.string().uuid().optional(),
});
export type LeadDashboardQuery = z.infer<typeof leadDashboardQuerySchema>;
