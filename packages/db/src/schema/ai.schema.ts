import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { tenants } from './tenants.schema';
import { users } from './users.schema';

export const aiModelTypeEnum = pgEnum('ai_model_type', ['LEAD_CONVERSION', 'OPPORTUNITY_WIN']);
export const aiModelStatusEnum = pgEnum('ai_model_status', ['TRAINING', 'ACTIVE', 'SUPERSEDED', 'FAILED']);
export const aiEntityTypeEnum = pgEnum('ai_entity_type', ['LEAD', 'OPPORTUNITY']);
export const aiRiskLevelEnum = pgEnum('ai_risk_level', ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'UNKNOWN']);
/**
 * Which layer produced a prediction. RULES is the deterministic scoring engine
 * that works with no history at all; MODEL is a trained per-tenant TensorFlow.js
 * net. Surfaced in the UI so a number is never presented as more than it is.
 */
export const aiPredictionSourceEnum = pgEnum('ai_prediction_source', ['RULES', 'MODEL']);
export const aiFactorDirectionEnum = pgEnum('ai_factor_direction', ['POSITIVE', 'NEGATIVE']);
export const aiTrainingGateEnum = pgEnum('ai_training_gate', [
  'PASSED',
  'INSUFFICIENT_DATA',
  /** Trained, but no better than the rules engine on held-out data — not activated. */
  'BELOW_QUALITY_BAR',
  /** Scored implausibly well, which means a feature is carrying the answer — not activated. */
  'SUSPECTED_LEAKAGE',
]);
export const aiFeedbackVerdictEnum = pgEnum('ai_feedback_verdict', ['CORRECT', 'INCORRECT', 'NOT_USEFUL']);

/**
 * One row per tenant — the same shape as `tenantSetupState`. Holds the
 * switches an administrator controls plus the two things that must be tunable
 * without a deploy: the score bands and the rule-engine feature weights.
 */
export const aiSettings = pgTable('ai_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id),
  aiEnabled: boolean('ai_enabled').default(true).notNull(),
  predictiveEnabled: boolean('predictive_enabled').default(true).notNull(),
  /** Off until a self-hosted LLM is actually deployed — see the module's deferred phases. */
  chatbotEnabled: boolean('chatbot_enabled').default(false).notNull(),
  provider: varchar('provider', { length: 30 }).default('SELF_HOSTED').notNull(),
  /** A model prediction below this confidence falls back to the rules engine rather than being shown. */
  confidenceThreshold: numeric('confidence_threshold', { precision: 5, scale: 2 }).default('60').notNull(),
  refreshFrequencyHours: integer('refresh_frequency_hours').default(24).notNull(),
  /** { cold: 30, warm: 60, hot: 80 } — upper bound of each band, so they are configurable per §7. */
  scoreBands: jsonb('score_bands'),
  /** Per-feature weights for the deterministic engine; null means "use the shipped defaults". */
  featureWeights: jsonb('feature_weights'),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedBy: uuid('updated_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/** A trained model belongs to exactly one tenant — one tenant's history never scores another's records. */
export const aiModelVersions = pgTable(
  'ai_model_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    modelType: aiModelTypeEnum('model_type').notNull(),
    version: integer('version').notNull(),
    status: aiModelStatusEnum('status').default('TRAINING').notNull(),
    trainedAt: timestamp('trained_at', { withTimezone: true }),
    trainingRows: integer('training_rows').default(0).notNull(),
    validationRows: integer('validation_rows').default(0).notNull(),
    accuracy: numeric('accuracy', { precision: 5, scale: 4 }),
    precision: numeric('precision', { precision: 5, scale: 4 }),
    recall: numeric('recall', { precision: 5, scale: 4 }),
    f1: numeric('f1', { precision: 5, scale: 4 }),
    auc: numeric('auc', { precision: 5, scale: 4 }),
    /** The ordered feature names the model was trained on — a prediction must never feed it a different vector. */
    featureSchema: jsonb('feature_schema'),
    /** Serialised tfjs weights. Small dense nets only; kept in-row rather than on disk so a redeploy cannot lose them. */
    weights: jsonb('weights'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('ai_model_versions_tenant_idx').on(table.tenantId),
    index('ai_model_versions_tenant_type_status_idx').on(table.tenantId, table.modelType, table.status),
    /** At most one ACTIVE model per tenant per type, enforced by the database. */
    uniqueIndex('ai_model_versions_active_idx')
      .on(table.tenantId, table.modelType)
      .where(sql`status = 'ACTIVE'`),
  ],
);

/** Append-only log of every training attempt, including the ones that were refused for want of data. */
export const aiTrainingRuns = pgTable(
  'ai_training_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    modelType: aiModelTypeEnum('model_type').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    gateResult: aiTrainingGateEnum('gate_result').notNull(),
    rowsConsidered: integer('rows_considered').default(0).notNull(),
    rowsLabelled: integer('rows_labelled').default(0).notNull(),
    /** Why the gate said what it said — this is what answers "why is there no model yet". */
    message: text('message'),
    modelVersionId: uuid('model_version_id').references(() => aiModelVersions.id),
    triggeredBy: uuid('triggered_by'),
  },
  (table) => [
    index('ai_training_runs_tenant_idx').on(table.tenantId),
    index('ai_training_runs_tenant_type_idx').on(table.tenantId, table.modelType, table.startedAt),
  ],
);

/**
 * The current prediction for one entity. Predictions are cached rather than
 * recomputed per page load; `expiresAt` drives the staleness refresh and
 * `inputHash` lets a write-triggered refresh skip work when nothing that feeds
 * the score actually changed.
 */
export const aiPredictions = pgTable(
  'ai_predictions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    entityType: aiEntityTypeEnum('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    predictionType: aiModelTypeEnum('prediction_type').notNull(),
    score: integer('score'),
    probability: numeric('probability', { precision: 5, scale: 2 }),
    confidence: numeric('confidence', { precision: 5, scale: 2 }),
    riskLevel: aiRiskLevelEnum('risk_level'),
    recommendedAction: varchar('recommended_action', { length: 255 }),
    recommendedReason: varchar('recommended_reason', { length: 500 }),
    source: aiPredictionSourceEnum('source').notNull(),
    modelVersionId: uuid('model_version_id').references(() => aiModelVersions.id),
    inputHash: varchar('input_hash', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
  },
  (table) => [
    index('ai_predictions_tenant_idx').on(table.tenantId),
    index('ai_predictions_entity_idx').on(table.tenantId, table.entityType, table.entityId),
    index('ai_predictions_expiry_idx').on(table.tenantId, table.expiresAt),
    /** Exactly one live prediction per entity per type; superseded rows get an expiry stamp. */
    uniqueIndex('ai_predictions_live_idx')
      .on(table.tenantId, table.entityType, table.entityId, table.predictionType)
      .where(sql`expires_at is null`),
  ],
);

/** The reasons behind a score. Every prediction the UI shows must be able to explain itself (§24). */
export const aiPredictionFactors = pgTable(
  'ai_prediction_factors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    predictionId: uuid('prediction_id')
      .notNull()
      .references(() => aiPredictions.id, { onDelete: 'cascade' }),
    direction: aiFactorDirectionEnum('direction').notNull(),
    label: varchar('label', { length: 150 }).notNull(),
    weight: numeric('weight', { precision: 6, scale: 2 }),
    detail: varchar('detail', { length: 300 }),
    sortOrder: integer('sort_order').default(0).notNull(),
  },
  (table) => [
    index('ai_prediction_factors_tenant_idx').on(table.tenantId),
    index('ai_prediction_factors_prediction_idx').on(table.predictionId),
  ],
);

/** Was the prediction any good? Collected now so a later retrain has something to learn from (§28). */
export const aiFeedback = pgTable(
  'ai_feedback',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    predictionId: uuid('prediction_id').references(() => aiPredictions.id, { onDelete: 'set null' }),
    entityType: aiEntityTypeEnum('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    userId: uuid('user_id').references(() => users.id),
    verdict: aiFeedbackVerdictEnum('verdict').notNull(),
    comment: varchar('comment', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('ai_feedback_tenant_idx').on(table.tenantId),
    index('ai_feedback_entity_idx').on(table.tenantId, table.entityType, table.entityId),
  ],
);
