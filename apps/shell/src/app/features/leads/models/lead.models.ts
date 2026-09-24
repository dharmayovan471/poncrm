import type { ActivityType, CustomerCategory, FollowUpStatus, FollowUpType } from '@pon/shared';

/** Matches the `leads` DB table (camelCase), as returned by every lead endpoint. */
export interface Lead {
  id: string;
  tenantId: string;
  leadNumber: string;
  leadName: string;
  companyName: string | null;
  contactPerson: string | null;
  email: string | null;
  mobile: string | null;
  alternateMobile: string | null;
  // Master-backed classification. The tenant owns these lists.
  leadSourceId: string | null;
  leadStatusId: string | null;
  leadStageId: string | null;
  leadTemperatureId: string | null;
  industryId: string | null;
  territoryId: string | null;
  salesTeamId: string | null;
  lostReasonId: string | null;
  /** An existing Customer this lead came in against, and which of that customer's Divisions. Both null for a brand-new prospect. */
  customerId: string | null;
  /** The shared new/ex/repeat classification — same field and values as `Opportunity.customerCategory`. */
  customerCategory: CustomerCategory | null;
  divisionId: string | null;

  // Resolved names, joined server-side so lists need no second request.
  statusName?: string | null;
  statusColour?: string | null;
  statusBehaviour?: string | null;
  stageName?: string | null;
  stageColour?: string | null;
  stageProbability?: string | null;
  temperatureName?: string | null;
  temperatureColour?: string | null;
  sourceName?: string | null;
  // Joined server-side for the list table — see `listLeads` in the backend.
  customerName?: string | null;
  customerCode?: string | null;
  divisionName?: string | null;
  divisionCode?: string | null;
  ownerName?: string | null;
  // Nearest PENDING follow-up, joined server-side for the lead list — null once nothing is scheduled.
  nextFollowUpDate?: string | null;
  nextFollowUpType?: FollowUpType | null;
  nextFollowUpRemarks?: string | null;
  // CRM Product badge, joined server-side for the lead list.
  firstProductName?: string | null;
  productCount?: number;
  assignedTo: string | null;
  productInterest: string | null;
  expectedValue: number | null;
  expectedClosingDate: string | null;
  addressLine1: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  gstNumber: string | null;
  panNumber: string | null;
  district: string | null;
  postalCode: string | null;
  countryId: string | null;
  stateId: string | null;
  districtId: string | null;
  latitude: string | null;
  longitude: string | null;
  formattedAddress: string | null;
  placeId: string | null;
  remarks: string | null;
  qualificationNotes: string | null;
  convertedAt: string | null;
  convertedBy: string | null;
  convertedValue: number | null;
  convertedNotes: string | null;
  lostReason: string | null;
  lostAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedBy: string | null;
  updatedAt: string;
}

export interface LeadActivity {
  id: string;
  leadId: string;
  type: ActivityType;
  subject: string;
  description: string | null;
  activityDate: string;
  createdBy: string | null;
  createdAt: string;
}

export interface LeadNote {
  id: string;
  leadId: string;
  note: string;
  createdBy: string | null;
  createdAt: string;
}

export interface LeadDocument {
  id: string;
  leadId: string;
  fileName: string;
  fileUrl: string;
  uploadedBy: string | null;
  createdAt: string;
}

export interface LeadFollowUp {
  id: string;
  leadId: string | null;
  opportunityId: string | null;
  followUpDate: string;
  followUpTime: string | null;
  followUpType: FollowUpType;
  remarks: string | null;
  status: FollowUpStatus;
  assignedTo: string | null;
  completedAt: string | null;
  /** Captured on completion — what happened, and what (if anything) comes next. */
  outcome: string | null;
  nextAction: string | null;
  cancelledReason: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedBy: string | null;
  updatedAt: string;
}

/** A follow-up as returned by the cross-parent `/api/tenant/follow-ups` list, which also carries the parent's own name. */
export interface FollowUpWithLead extends LeadFollowUp {
  leadName: string | null;
  relatedName?: string | null;
}

export interface TimelineEntry {
  kind: string;
  occurredAt: string;
  summary: string;
  detail?: unknown;
}

/**
 * Shape confirmed only loosely against the contract ("a flat object of
 * numbers") - rendered defensively via `Object.entries` rather than
 * hard-coding key names, in case the backend's exact field set differs.
 */
export type LeadDashboardSummary = Record<string, number>;

export interface LeadTrendPoint {
  label: string;
  count: number;
}

export interface LeadSourceAnalysisPoint {
  source: string;
  count: number;
}

export interface LeadStatusAnalysisPoint {
  status: string;
  colour: string | null;
  count: number;
}

export interface LeadTemperatureAnalysisPoint {
  temperature: string;
  colour: string | null;
  count: number;
}

export interface LeadOwnerPerformanceRow {
  ownerId: string | null;
  ownerName: string;
  total: number;
  qualified: number;
  converted: number;
  conversionRate: number;
}

/* ==================================================================== */
/* Lead Dashboard overview — the redesigned /dashboard screen's payload */
/* ==================================================================== */

export interface LeadDashboardFilters {
  dateFrom?: string;
  dateTo?: string;
  /** What `dateFrom`/`dateTo` filter against — a lead's own creation, or a follow-up scheduled in that window. Absent behaves as `CREATED`. */
  dateBasis?: 'CREATED' | 'FOLLOW_UP';
  assignedTo?: string;
  /** Multiple salespeople at once — sent as CSV, same convention as every other `*Ids` filter below. */
  assignedToIds?: string;
  salesTeamId?: string;
  leadSourceId?: string;
  industryId?: string;
  customerId?: string;
  divisionId?: string;
  divisionIds?: string;

  /** One box searching company name, contact person, mobile, email, lead/opportunity number and the requirement lines. */
  search?: string;
  /** A substring match against the lead's own company name only — narrower than `search`. */
  companyName?: string;
  /** The linked Customer's own type/status — a lead with no Customer yet never matches either. */
  customerTypeIds?: string;
  customerStatus?: string;
  /** A named contact on the lead (not the free-text `contactPerson` column). */
  contactPersonIds?: string;

  productId?: string;
  productTypeIds?: string;
  requirementStatus?: string;

  followUpStatus?: string;
  followUpType?: string;
  /** Who the follow-up itself is assigned to — may differ from the lead's own `assignedTo`. */
  followUpAssignedTo?: string;
  /** Has a PENDING follow-up on exactly this date. */
  nextFollowUpDate?: string;
  /** Has at least one PENDING follow-up whose date has already passed. */
  overdueFollowUpsOnly?: boolean;
}

export interface KpiWithDelta {
  value: number;
  growthPercent: number | null;
}

export interface LeadDashboardKpis {
  total: KpiWithDelta;
  new: KpiWithDelta;
  qualified: KpiWithDelta;
  hot: KpiWithDelta;
  won: KpiWithDelta;
  lost: KpiWithDelta;
  pipelineValue: KpiWithDelta;
  wonValue: number;
  followUpsDue: number;
  /** The shared new/ex/repeat Customer Type classification — see `CustomerCategory`. */
  newCustomer: number;
  exCustomer: number;
  repeatLead: number;
}

export interface LeadFunnelStage {
  stageId: string;
  stageName: string;
  colour: string | null;
  count: number;
  value: number;
  percent: number;
}

export interface LeadTrendSeriesPoint {
  label: string;
  created: number;
  qualified: number;
  won: number;
}

export interface LeadSourcePerformanceRow {
  sourceId: string | null;
  source: string;
  count: number;
  percent: number;
  conversionRate: number;
  value: number;
}

export interface LeadStatusDistributionRow {
  statusId: string | null;
  status: string;
  colour: string | null;
  count: number;
  percent: number;
}

export interface LeadTemperatureRow {
  temperature: string;
  code: string | null;
  colour: string | null;
  count: number;
  value: number;
}

export interface LeadFollowUpActivity {
  dueToday: number;
  overdue: number;
  upcoming: number;
  completed: number;
}

export interface LeadFollowUpTrendPoint {
  label: string;
  scheduled: number;
  completed: number;
}

export interface LeadSalesPersonRow {
  rank: number;
  ownerId: string | null;
  ownerName: string;
  total: number;
  qualified: number;
  won: number;
  conversionRate: number;
  wonValue: number;
}

export interface LeadDashboardRecentLead {
  id: string;
  leadNumber: string;
  leadName: string;
  companyName: string | null;
  customerId: string | null;
  customerName: string | null;
  divisionId: string | null;
  divisionName: string | null;
  sourceName: string | null;
  ownerName: string | null;
  statusName: string | null;
  statusColour: string | null;
  temperatureName: string | null;
  temperatureColour: string | null;
  expectedValue: number | null;
  nextFollowUpDate: string | null;
  createdAt: string;
}

export interface LeadDashboardTodaysFollowUp {
  id: string;
  leadId: string | null;
  followUpTime: string | null;
  followUpType: FollowUpType;
  status: FollowUpStatus;
  leadName: string | null;
  customerName: string | null;
  divisionName: string | null;
  ownerName: string | null;
  isOverdue: boolean;
}

export interface LeadPipelineValueBreakdown {
  active: number;
  qualified: number;
  expected: number;
  won: number;
  lost: number;
}

export interface LeadDivisionAnalyticsRow {
  customerId: string | null;
  customerName: string | null;
  divisionId: string | null;
  divisionName: string | null;
  leadCount: number;
  qualified: number;
  won: number;
  pipelineValue: number;
}

export interface LeadInsight {
  tone: 'positive' | 'warning';
  message: string;
}

export interface LeadDashboardOverview {
  kpis: LeadDashboardKpis;
  funnel: LeadFunnelStage[];
  trend: LeadTrendSeriesPoint[];
  sourcePerformance: LeadSourcePerformanceRow[];
  statusDistribution: LeadStatusDistributionRow[];
  temperature: LeadTemperatureRow[];
  followUpActivity: LeadFollowUpActivity;
  followUpTrend: LeadFollowUpTrendPoint[];
  salesPerformance: LeadSalesPersonRow[];
  topPerformers: LeadSalesPersonRow[];
  recentLeads: LeadDashboardRecentLead[];
  todaysFollowUps: LeadDashboardTodaysFollowUp[];
  pipelineValueBreakdown: LeadPipelineValueBreakdown;
  divisionAnalytics: LeadDivisionAnalyticsRow[];
  insights: LeadInsight[];
}
