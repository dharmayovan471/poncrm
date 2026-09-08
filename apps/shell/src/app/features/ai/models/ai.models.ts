import type { AiFeatureWeights, AiScoreBands } from '@pon/shared';

export type AiEntityType = 'LEAD' | 'OPPORTUNITY';
export type AiPredictionSource = 'RULES' | 'MODEL';
/** UNKNOWN means there was too little signal to judge — not that the record is safe. */
export type AiRiskLevel = 'UNKNOWN' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type AiModelType = 'LEAD_CONVERSION' | 'OPPORTUNITY_WIN';
export type AiGateResult = 'PASSED' | 'INSUFFICIENT_DATA' | 'BELOW_QUALITY_BAR' | 'SUSPECTED_LEAKAGE';

export interface AiFactor {
  direction: 'POSITIVE' | 'NEGATIVE';
  label: string;
  weight: number;
  detail?: string;
}

export interface AiPrediction {
  entityType: AiEntityType;
  entityId: string;
  score: number;
  band: string;
  probability: number;
  confidence: number;
  riskLevel: AiRiskLevel;
  /** Which layer produced this — shown on every card so rules output is never mistaken for a model. */
  source: AiPredictionSource;
  recommendedAction: string;
  recommendedReason: string;
  modelVersion: number | null;
  factors: AiFactor[];
  computedAt: string;
}

export interface AiModelStatus {
  modelType: AiModelType;
  active: boolean;
  version: number | null;
  lastRunAt: string | null;
  lastRunResult: AiGateResult | null;
  message: string;
}

export interface AiDashboard {
  kpis: {
    scoredLeads: number;
    hotLeads: number;
    averageLeadScore: number;
    averageConversionProbability: number;
    scoredOpportunities: number;
    highWinProbability: number;
    atRiskOpportunities: number;
    aiExpectedRevenue: number;
  };
  leadScoreDistribution: Array<{ from: number; to: number; count: number }>;
  oppScoreDistribution: Array<{ from: number; to: number; count: number }>;
  riskBreakdown: Record<AiRiskLevel, number>;
  /** Keyed by band, not a list — the component orders it for display. */
  pipelineByConfidence: Record<string, { deals: number; value: number; weighted: number }>;
  topRisks: Array<{
    id: string;
    name: string;
    number: string;
    expectedValue: number;
    probability: number;
    riskLevel: AiRiskLevel;
    recommendedAction: string;
    recommendedReason: string;
  }>;
  topLeads: Array<{ id: string; name: string; number: string; score: number; probability: number; recommendedAction: string }>;
  /** How much of the book has actually been scored — the dashboard says so rather than implying full coverage. */
  coverage: { leads: number; scoredLeads: number; opportunities: number; scoredOpportunities: number };
  models: AiModelStatus[];
  scoreBands: AiScoreBands;
}

export interface AiSettings {
  aiEnabled: boolean;
  predictiveEnabled: boolean;
  confidenceThreshold: number;
  refreshFrequencyHours: number;
  scoreBands: AiScoreBands;
  leadWeights: AiFeatureWeights;
  opportunityWeights: AiFeatureWeights;
  provider: string;
}

export interface AiModelVersion {
  id: string;
  modelType: AiModelType;
  version: number;
  status: 'TRAINING' | 'ACTIVE' | 'SUPERSEDED' | 'FAILED';
  trainedAt: string | null;
  trainingRows: number | null;
  validationRows: number | null;
  accuracy: number | null;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  auc: number | null;
  notes: string | null;
}

export interface AiTrainingRun {
  id: string;
  modelType: AiModelType;
  startedAt: string;
  finishedAt: string | null;
  gateResult: AiGateResult;
  rowsConsidered: number | null;
  rowsLabelled: number | null;
  message: string | null;
}

export interface AiModelsView {
  versions: AiModelVersion[];
  runs: AiTrainingRun[];
}

export interface AiTrainingOutcome {
  gateResult: AiGateResult;
  message: string;
  rowsConsidered: number;
  rowsLabelled: number;
  modelVersionId?: string;
  metrics?: { accuracy: number; precision: number; recall: number; f1: number; auc: number };
}

export interface AiBackfillOutcome {
  entityType: AiEntityType;
  /** Records with no live prediction when the call started. */
  pending: number;
  scored: number;
  /** Zero means the catch-up is finished. */
  remaining: number;
}
