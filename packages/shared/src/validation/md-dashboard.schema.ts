import { z } from 'zod';

/**
 * `dateFrom`/`dateTo` are validated as real calendar dates rather than passed
 * through as bare strings. An unvalidated string reaches `new Date(...)`
 * downstream, and an unparseable one becomes `Invalid Date` — which Postgres
 * then rejects with a raw driver error, a 500 rather than the 422 a bad
 * request should get.
 */
const isoDate = z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), { message: 'Must be a valid date' });

export const mdDashboardQuerySchema = z.object({
  dateFrom: isoDate.optional(),
  dateTo: isoDate.optional(),
  warehouseId: z.string().uuid().optional(),
  salesTeamId: z.string().uuid().optional(),
  assignedTo: z.string().uuid().optional(),
});
export type MdDashboardQuery = z.infer<typeof mdDashboardQuerySchema>;
