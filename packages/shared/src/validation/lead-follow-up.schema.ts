import { z } from 'zod';
import { FOLLOWUP_TYPES } from '../constants/lead';

/** Exactly one parent — a follow-up belongs to a Lead or an Opportunity, never both, never neither. */
function exactlyOneFollowUpParent(v: { leadId?: string; opportunityId?: string }) {
  return [v.leadId, v.opportunityId].filter(Boolean).length === 1;
}

export const createLeadFollowUpSchema = z
  .object({
    leadId: z.string().uuid().optional(),
    opportunityId: z.string().uuid().optional(),
    followUpDate: z.string().min(1, 'Follow-up date is required'),
    followUpTime: z.string().max(5).optional(),
    followUpType: z.enum(FOLLOWUP_TYPES, { message: 'Select how this follow-up will happen' }),
    remarks: z.string().max(2000).optional(),
    /** "Next Follow-up By" — a real user id, resolved from an active-employees-only picker on the frontend. */
    assignedTo: z.string().uuid().optional(),
  })
  .refine(exactlyOneFollowUpParent, { message: 'A follow-up belongs to exactly one lead or opportunity', path: ['leadId'] });
export type CreateLeadFollowUpInput = z.infer<typeof createLeadFollowUpSchema>;

export const editFollowUpSchema = z.object({
  followUpDate: z.string().min(1, 'Follow-up date is required'),
  followUpTime: z.string().max(5).optional(),
  followUpType: z.enum(FOLLOWUP_TYPES, { message: 'Select how this follow-up will happen' }),
  remarks: z.string().max(2000).optional(),
  assignedTo: z.string().uuid().optional(),
});
export type EditFollowUpInput = z.infer<typeof editFollowUpSchema>;

/** Captured when closing a follow-up out — what happened, and what (if anything) comes next. */
export const completeFollowUpSchema = z.object({
  outcome: z.string().max(2000).optional(),
  nextAction: z.string().max(1000).optional(),
});
export type CompleteFollowUpInput = z.infer<typeof completeFollowUpSchema>;

export const cancelFollowUpSchema = z.object({
  cancelledReason: z.string().min(1, 'A reason is required').max(255),
});
export type CancelFollowUpInput = z.infer<typeof cancelFollowUpSchema>;

export const followUpListQuerySchema = z.object({
  filter: z.enum(['today', 'overdue', 'upcoming', 'all']).default('all'),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});
export type FollowUpListQuery = z.infer<typeof followUpListQuerySchema>;
