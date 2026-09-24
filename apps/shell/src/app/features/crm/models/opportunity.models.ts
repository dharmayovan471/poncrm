import type { CustomerCategory, LeadBehaviour } from '@pon/shared';
import type { CrmMasterRow } from './crm-master.models';

type Numeric = string;

export interface Opportunity {
  id: string;
  opportunityNumber: string;
  opportunityName: string;
  leadId: string | null;
  customerId: string | null;
  /** The shared new/ex/repeat classification — same field and values as `Lead.customerCategory`. */
  customerCategory: CustomerCategory | null;
  divisionId: string | null;
  contactId: string | null;
  stageId: string;
  probabilityPercent: Numeric;
  expectedValue: Numeric;
  expectedClosingDate: string | null;
  assignedTo: string | null;
  salesTeamId: string | null;
  territoryId: string | null;
  sourceId: string | null;
  wonAt: string | null;
  lostAt: string | null;
  lostReasonId: string | null;
  closedValue: Numeric | null;
  /** Set when a closed enquiry was put back into the pipeline for the same customer. */
  reopenedAt: string | null;
  /** The enquiry this one's requirements were copied from, when raised for a different customer. */
  copiedFromOpportunityId: string | null;
  remarks: string | null;

  /** The Lead's field set, carried across on conversion and editable on a deal raised directly. */
  companyName: string | null;
  contactPerson: string | null;
  email: string | null;
  mobile: string | null;
  alternateMobile: string | null;
  industryId: string | null;
  temperatureId: string | null;
  campaignId: string | null;
  productInterest: string | null;
  addressLine1: string | null;
  city: string | null;
  district: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  countryId: string | null;
  stateId: string | null;
  districtId: string | null;
  latitude: Numeric | null;
  longitude: Numeric | null;
  formattedAddress: string | null;
  placeId: string | null;
  gstNumber: string | null;
  panNumber: string | null;
  qualificationNotes: string | null;

  createdAt: string;

  // Resolved server-side.
  stageName?: string | null;
  stageColour?: string | null;
  stageBehaviour?: LeadBehaviour | null;
  stageOrder?: number | null;
  customerName?: string | null;
  contactName?: string | null;
  ownerFirstName?: string | null;
  ownerLastName?: string | null;
  /** The originating enquiry, resolved from `leadId` — null on a deal raised directly. */
  leadNumber?: string | null;
  leadName?: string | null;
}

export interface StageHistoryEntry {
  id: string;
  fromStageId: string | null;
  toStageId: string;
  toStageName: string;
  probabilityPercent: Numeric;
  expectedValue: Numeric;
  daysInPreviousStage: number | null;
  comments: string | null;
  movedAt: string;
}

export interface OpportunityDetail extends Opportunity {
  stageHistory: StageHistoryEntry[];
}

/** One Kanban column: the stage, its visible cards, and totals over every card. */
export interface PipelineColumn {
  stage: CrmMasterRow;
  deals: Opportunity[];
  totalCount: number;
  totalValue: Numeric;
  weightedValue: Numeric;
}

export interface PipelineBoard {
  columns: PipelineColumn[];
}

export interface PipelineMetrics {
  totalOpportunities: number;
  openCount: number;
  wonCount: number;
  lostCount: number;
  pipelineValue: Numeric;
  weightedPipelineValue: Numeric;
  wonValue: Numeric;
  lostValue: Numeric;
  conversionRate: number;
  averageDealSize: Numeric;
  averageSalesCycleDays: number | null;
}
