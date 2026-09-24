import { z } from 'zod';

/** One table serves every dashboard that grows this feature — see the schema comment. */
export const DASHBOARD_KEYS = ['LEAD_DASHBOARD', 'CRM_DASHBOARD'] as const;
export type DashboardKey = (typeof DASHBOARD_KEYS)[number];

export const createSavedFilterSchema = z.object({
  dashboardKey: z.enum(DASHBOARD_KEYS),
  name: z.string().min(1, 'Name this view').max(150),
  /** The exact filter query object the dashboard was showing — opaque to validation, replayed verbatim on load. */
  filters: z.record(z.string(), z.unknown()),
});
export type CreateSavedFilterInput = z.infer<typeof createSavedFilterSchema>;

export const savedFilterListQuerySchema = z.object({
  dashboardKey: z.enum(DASHBOARD_KEYS),
});
export type SavedFilterListQuery = z.infer<typeof savedFilterListQuerySchema>;
