import { z } from 'zod';

export const CAMPAIGN_STATUSES = ['DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED', 'COMPLETED', 'CANCELLED'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const AUDIENCE_TYPES = ['LEADS', 'CUSTOMERS', 'PROSPECTS', 'NEW_CUSTOMERS', 'CUSTOM'] as const;
export type AudienceType = (typeof AUDIENCE_TYPES)[number];

export const CAMPAIGN_RESPONSES = [
  'PENDING',
  'CONTACTED',
  'INTERESTED',
  'NOT_INTERESTED',
  'CONVERTED',
  'UNSUBSCRIBED',
  'INVALID',
] as const;
export type CampaignResponse = (typeof CAMPAIGN_RESPONSES)[number];

export const EXPENSE_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'POSTED'] as const;
export type CampaignExpenseStatus = (typeof EXPENSE_STATUSES)[number];

export const EXPENSE_CATEGORIES = [
  'ADVERTISING',
  'PRINTING',
  'EVENTS',
  'TRAVEL',
  'AGENCY',
  'DIGITAL',
  'SMS',
  'EMAIL',
  'SOCIAL_MEDIA',
  'OTHER',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const createCampaignSchema = z
  .object({
    campaignName: z.string().min(1, 'Campaign name is required').max(255),
    campaignNumber: z.string().max(30).optional(),
    campaignTypeId: z.string().uuid().optional(),
    channelId: z.string().uuid().optional(),
    objective: z.string().max(2000).optional(),

    startDate: z.string().optional(),
    endDate: z.string().optional(),

    ownerId: z.string().uuid().optional(),
    salesTeamId: z.string().uuid().optional(),
    territoryId: z.string().uuid().optional(),
    leadSourceId: z.string().uuid().optional(),

    audienceType: z.enum(AUDIENCE_TYPES).default('LEADS'),
    plannedBudget: z.number().min(0, 'Budget cannot be negative').default(0),
    expectedRevenue: z.number().min(0, 'Expected revenue cannot be negative').default(0),
    expectedLeads: z.number().int().min(0).max(1_000_000).default(0),
    description: z.string().max(2000).optional(),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    message: 'End date cannot be before the start date',
    path: ['endDate'],
  });
export type CreateCampaignInput = z.infer<typeof createCampaignSchema>;

/** The number is assigned once, and status moves through its own endpoint. */
export const updateCampaignSchema = z
  .object({
    campaignName: z.string().min(1).max(255).optional(),
    campaignTypeId: z.string().uuid().optional(),
    channelId: z.string().uuid().optional(),
    objective: z.string().max(2000).optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    ownerId: z.string().uuid().optional(),
    salesTeamId: z.string().uuid().optional(),
    territoryId: z.string().uuid().optional(),
    leadSourceId: z.string().uuid().optional(),
    audienceType: z.enum(AUDIENCE_TYPES).optional(),
    plannedBudget: z.number().min(0).optional(),
    expectedRevenue: z.number().min(0).optional(),
    expectedLeads: z.number().int().min(0).max(1_000_000).optional(),
    description: z.string().max(2000).optional(),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    message: 'End date cannot be before the start date',
    path: ['endDate'],
  });
export type UpdateCampaignInput = z.infer<typeof updateCampaignSchema>;

export const changeCampaignStatusSchema = z.object({
  status: z.enum(CAMPAIGN_STATUSES),
  comments: z.string().max(2000).optional(),
});
export type ChangeCampaignStatusInput = z.infer<typeof changeCampaignStatusSchema>;

export const campaignListQuerySchema = z.object({
  search: z.string().max(255).optional(),
  status: z.enum(CAMPAIGN_STATUSES).optional(),
  campaignTypeId: z.string().uuid().optional(),
  channelId: z.string().uuid().optional(),
  ownerId: z.string().uuid().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['campaignName', 'startDate', 'plannedBudget', 'createdAt']).default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});
export type CampaignListQuery = z.infer<typeof campaignListQuerySchema>;

/** Adding people to a campaign's audience. */
export const addCampaignMembersSchema = z
  .object({
    leadIds: z.array(z.string().uuid()).max(1000).optional(),
    contactIds: z.array(z.string().uuid()).max(1000).optional(),
  })
  .refine((v) => (v.leadIds?.length ?? 0) + (v.contactIds?.length ?? 0) > 0, {
    message: 'Select at least one lead or contact',
    path: ['leadIds'],
  });
export type AddCampaignMembersInput = z.infer<typeof addCampaignMembersSchema>;

export const recordResponseSchema = z.object({
  response: z.enum(CAMPAIGN_RESPONSES),
  remarks: z.string().max(500).optional(),
});
export type RecordResponseInput = z.infer<typeof recordResponseSchema>;

export const campaignMemberListQuerySchema = z.object({
  response: z.enum(CAMPAIGN_RESPONSES).optional(),
  search: z.string().max(255).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(50),
});
export type CampaignMemberListQuery = z.infer<typeof campaignMemberListQuerySchema>;

export const createCampaignExpenseSchema = z.object({
  expenseDate: z.string().min(1, 'Expense date is required'),
  category: z.enum(EXPENSE_CATEGORIES),
  description: z.string().max(2000).optional(),
  amount: z.number().positive('Amount must be greater than 0'),
  vendor: z.string().max(255).optional(),
  referenceNumber: z.string().max(60).optional(),
});
export type CreateCampaignExpenseInput = z.infer<typeof createCampaignExpenseSchema>;

export const updateCampaignExpenseSchema = createCampaignExpenseSchema.partial();
export type UpdateCampaignExpenseInput = z.infer<typeof updateCampaignExpenseSchema>;

export const decideCampaignExpenseSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  comments: z.string().max(2000).optional(),
});
export type DecideCampaignExpenseInput = z.infer<typeof decideCampaignExpenseSchema>;

/** Turning a campaign member into a CRM lead. */
export const convertMemberToLeadSchema = z.object({
  leadName: z.string().min(1).max(150).optional(),
  companyName: z.string().max(255).optional(),
  email: z.string().max(255).email().optional().or(z.literal('')),
  mobile: z.string().max(20).optional(),
  expectedValue: z.number().min(0).optional(),
});
export type ConvertMemberToLeadInput = z.infer<typeof convertMemberToLeadSchema>;
