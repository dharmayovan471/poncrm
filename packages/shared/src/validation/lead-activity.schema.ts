import { z } from 'zod';
import { ACTIVITY_TYPES } from '../constants/lead';

export const createLeadActivitySchema = z.object({
  type: z.enum(ACTIVITY_TYPES),
  subject: z.string().min(1, 'Subject is required').max(255),
  description: z.string().max(2000).optional(),
  activityDate: z.string().optional(),
});
export type CreateLeadActivityInput = z.infer<typeof createLeadActivitySchema>;
