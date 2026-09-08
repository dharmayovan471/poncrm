export const AI_MODEL_TYPES = ['LEAD_CONVERSION', 'OPPORTUNITY_WIN'] as const;
export type AiModelType = (typeof AI_MODEL_TYPES)[number];

export const AI_ENTITY_TYPES = ['LEAD', 'OPPORTUNITY'] as const;
export type AiEntityType = (typeof AI_ENTITY_TYPES)[number];

/** UNKNOWN is a real answer: too little signal to judge a record's trajectory. */
export const AI_RISK_LEVELS = ['UNKNOWN', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type AiRiskLevel = (typeof AI_RISK_LEVELS)[number];

/** RULES = deterministic engine (works with no history); MODEL = trained per-tenant net. Always shown to the user. */
export const AI_PREDICTION_SOURCES = ['RULES', 'MODEL'] as const;
export type AiPredictionSource = (typeof AI_PREDICTION_SOURCES)[number];

export const AI_MODEL_STATUSES = ['TRAINING', 'ACTIVE', 'SUPERSEDED', 'FAILED'] as const;
export type AiModelStatus = (typeof AI_MODEL_STATUSES)[number];

export const AI_FEEDBACK_VERDICTS = ['CORRECT', 'INCORRECT', 'NOT_USEFUL'] as const;
export type AiFeedbackVerdict = (typeof AI_FEEDBACK_VERDICTS)[number];

/**
 * Upper bound of each band. Configurable per tenant (§7) — these are only the
 * shipped defaults, stored on `aiSettings.scoreBands` when a tenant changes them.
 */
export interface AiScoreBands {
  cold: number;
  warm: number;
  hot: number;
}
export const DEFAULT_SCORE_BANDS: AiScoreBands = { cold: 30, warm: 60, hot: 80 };

export type AiScoreBand = 'COLD' | 'WARM' | 'HOT' | 'VERY_HOT';

export function classifyScore(score: number, bands: AiScoreBands = DEFAULT_SCORE_BANDS): AiScoreBand {
  if (score <= bands.cold) return 'COLD';
  if (score <= bands.warm) return 'WARM';
  if (score <= bands.hot) return 'HOT';
  return 'VERY_HOT';
}

/**
 * Weights for the deterministic scoring engine, as points out of 100.
 *
 * These are a starting point derived from what this CRM actually records, not
 * a universal truth — every one is tenant-overridable via
 * `aiSettings.featureWeights` so a business can tune scoring without a deploy.
 */
export interface AiFeatureWeights {
  expectedValue: number;
  temperature: number;
  stageProgress: number;
  followUpEngagement: number;
  recency: number;
  requirementClarity: number;
  contactability: number;
  ownership: number;
}

export const DEFAULT_LEAD_WEIGHTS: AiFeatureWeights = {
  expectedValue: 18,
  temperature: 16,
  stageProgress: 16,
  followUpEngagement: 16,
  recency: 14,
  requirementClarity: 8,
  contactability: 8,
  ownership: 4,
};

export const DEFAULT_OPPORTUNITY_WEIGHTS: AiFeatureWeights = {
  expectedValue: 14,
  temperature: 0,
  stageProgress: 30,
  followUpEngagement: 16,
  recency: 20,
  requirementClarity: 8,
  contactability: 6,
  ownership: 6,
};

/**
 * Minimum labelled outcomes before a tenant's own model may take over from the
 * rules engine. Below this the module reports LEARNING rather than inventing a
 * number (§21/§23).
 */
export const MODEL_TRAINING_GATE = {
  minLabelledRows: 80,
  minPerClassRows: 25,
  /** A feature present on fewer than this share of rows is dropped from training as noise. */
  minFeatureCoverage: 0.2,
} as const;

/**
 * The second gate, applied to the *trained* model rather than the data.
 *
 * Enough rows is not the same as a model worth trusting. A net that cannot beat
 * the rules engine must not silently replace it, and one that looks flawless is
 * far more likely to be reading the answer out of its own inputs than to have
 * genuinely solved sales forecasting. Both are refused, and the reason is
 * recorded so the settings screen can say which happened.
 *
 * `maxAuc` exists because we were bitten by exactly this: the first opportunity
 * model scored AUC 1.000 because a closed deal's stage *is* its outcome
 * (Closed Won = 100% probability, Closed Lost = 0%). Training now snapshots the
 * pre-close state, and this bound is the tripwire if a leak ever returns.
 */
export const MODEL_QUALITY_GATE = {
  /** Below this the model adds nothing over the rules engine, so it is not activated. */
  minAuc: 0.65,
  /** At or above this, suspect leakage rather than skill. Real CRM data is never this clean. */
  maxAuc: 0.995,
} as const;

/** Default staleness window for a cached prediction, overridable per tenant. */
export const DEFAULT_PREDICTION_TTL_HOURS = 24;
