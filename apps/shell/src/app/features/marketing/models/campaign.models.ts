import type { AudienceType, CampaignExpenseStatus, CampaignResponse, CampaignStatus, ExpenseCategory } from '@pon/shared';

export interface Campaign {
  id: string;
  campaignNumber: string;
  campaignName: string;
  campaignTypeId: string | null;
  channelId: string | null;
  objective: string | null;
  startDate: string | null;
  endDate: string | null;
  ownerId: string | null;
  salesTeamId: string | null;
  territoryId: string | null;
  leadSourceId: string | null;
  audienceType: AudienceType;
  status: CampaignStatus;
  plannedBudget: string;
  expectedRevenue: string;
  expectedLeads: number;
  description: string | null;
  launchedAt: string | null;
  completedAt: string | null;
  createdAt: string;

  campaignTypeName?: string | null;
  channelName?: string | null;
  ownerFirstName?: string | null;
  ownerLastName?: string | null;

  /** Derived server-side on every read — never stored on the campaign row. */
  memberCount?: number;
  leadCount?: number;
  actualExpense?: string;
  remainingBudget?: string;
}

export interface CampaignMetrics {
  audienceSize: number;
  responded: number;
  responseRate: number;
  byResponse: Partial<Record<CampaignResponse, number>>;

  leadsGenerated: number;
  convertedLeads: number;
  conversionRate: number;

  plannedBudget: string;
  actualExpense: string;
  remainingBudget: string;
  revenue: string;

  /** Null rather than zero when nothing was generated — no data, not free. */
  costPerLead: string | null;
  costPerConversion: string | null;
  roi: number | null;
}

export interface CampaignDetail extends Campaign {
  metrics: CampaignMetrics;
  allowedTransitions: CampaignStatus[];
}

export interface CampaignMember {
  id: string;
  leadId: string | null;
  contactId: string | null;
  response: CampaignResponse;
  respondedAt: string | null;
  remarks: string | null;
  leadName: string | null;
  leadNumber: string | null;
  contactName: string | null;
  customerName: string | null;
}

export interface CampaignExpense {
  id: string;
  expenseNumber: string;
  expenseDate: string;
  category: ExpenseCategory;
  description: string | null;
  amount: string;
  vendor: string | null;
  referenceNumber: string | null;
  status: CampaignExpenseStatus;
  approvedById: string | null;
  approvedAt: string | null;
  approvalComments: string | null;
  postedAt: string | null;
}

export interface AddMembersResult {
  added: number;
  skipped: number;
}
