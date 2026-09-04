import type { LeadBehaviour } from '@pon/shared';
import type { CrmMasterRow } from './crm-master.models';

type Numeric = string;

export interface Opportunity {
  id: string;
  opportunityNumber: string;
  opportunityName: string;
  leadId: string | null;
  customerId: string | null;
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
  remarks: string | null;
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
