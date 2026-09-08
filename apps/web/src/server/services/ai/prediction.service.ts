import { createHash } from 'node:crypto';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  classifyScore,
  DEFAULT_LEAD_WEIGHTS,
  DEFAULT_OPPORTUNITY_WEIGHTS,
  DEFAULT_PREDICTION_TTL_HOURS,
  DEFAULT_SCORE_BANDS,
  type AiEntityType,
  type AiFeatureWeights,
  type AiScoreBands,
} from '@pon/shared';
import { NotFoundError } from '@/lib/http';
import { aiModelVersions, aiPredictionFactors, aiPredictions, aiSettings, db } from '../../db';
import {
  buildLeadFeatures,
  buildOpportunityFeatures,
  loadLeadFeatureRows,
  loadOpportunityFeatureRows,
  type FeatureVector,
} from './feature-extractor.service';
import { loadActiveModel } from './model.service';
import { nextBestActionForLead, nextBestActionForOpportunity } from './next-best-action.service';
import { riskForScore, scoreLead, scoreOpportunity, type ScoreResult } from './scoring-engine.service';

/**
 * The one entry point every AI route calls.
 *
 * Reads a cached prediction; recomputes only when it is missing, expired, or
 * the inputs that feed it have changed. A trained model is used when one is
 * active AND its confidence clears the tenant's threshold — otherwise the
 * deterministic engine answers, and the response says which produced it.
 */

export interface PredictionResult {
  entityType: AiEntityType;
  entityId: string;
  score: number;
  band: ReturnType<typeof classifyScore>;
  probability: number;
  confidence: number;
  riskLevel: string;
  source: 'RULES' | 'MODEL';
  recommendedAction: string;
  recommendedReason: string;
  modelVersion: number | null;
  /** Internal: the model row behind this prediction, persisted so a cached read can name its version. */
  modelVersionId?: string | null;
  factors: Array<{ direction: 'POSITIVE' | 'NEGATIVE'; label: string; weight: number; detail?: string }>;
  computedAt: Date;
}

export interface TenantAiConfig {
  aiEnabled: boolean;
  predictiveEnabled: boolean;
  confidenceThreshold: number;
  refreshFrequencyHours: number;
  scoreBands: AiScoreBands;
  leadWeights: AiFeatureWeights;
  opportunityWeights: AiFeatureWeights;
}

export async function getTenantAiConfig(tenantId: string): Promise<TenantAiConfig> {
  const [row] = await db.select().from(aiSettings).where(eq(aiSettings.tenantId, tenantId)).limit(1);

  const weights = (row?.featureWeights ?? null) as { lead?: AiFeatureWeights; opportunity?: AiFeatureWeights } | null;

  return {
    aiEnabled: row?.aiEnabled ?? true,
    predictiveEnabled: row?.predictiveEnabled ?? true,
    confidenceThreshold: row ? Number(row.confidenceThreshold) : 60,
    refreshFrequencyHours: row?.refreshFrequencyHours ?? DEFAULT_PREDICTION_TTL_HOURS,
    scoreBands: (row?.scoreBands as AiScoreBands | null) ?? DEFAULT_SCORE_BANDS,
    leadWeights: weights?.lead ?? DEFAULT_LEAD_WEIGHTS,
    opportunityWeights: weights?.opportunity ?? DEFAULT_OPPORTUNITY_WEIGHTS,
  };
}

/** Hash of the inputs a score depends on — lets a write-triggered refresh skip work when nothing relevant changed. */
function hashVector(vector: FeatureVector): string {
  return createHash('sha256').update(vector.values.map((v) => v.toFixed(4)).join('|')).digest('hex').slice(0, 64);
}

function toResult(
  entityType: AiEntityType,
  entityId: string,
  vector: FeatureVector,
  scored: ScoreResult,
  source: 'RULES' | 'MODEL',
  modelVersion: number | null,
  bands: AiScoreBands,
  modelVersionId: string | null = null,
): PredictionResult {
  const nba = entityType === 'LEAD' ? nextBestActionForLead(vector, scored) : nextBestActionForOpportunity(vector, scored);
  return {
    entityType,
    entityId,
    score: scored.score,
    band: classifyScore(scored.score, bands),
    probability: scored.probability,
    confidence: scored.confidence,
    riskLevel: scored.riskLevel,
    source,
    recommendedAction: nba.action,
    recommendedReason: nba.reason,
    modelVersion,
    modelVersionId,
    factors: scored.factors,
    computedAt: new Date(),
  };
}

/**
 * Scores one entity. The model, when present, replaces the probability and the
 * risk band derived from it, but leaves the rules engine's factors in place as
 * the explanation — the factors describe the record, not the arithmetic, so
 * they stay true either way.
 */
async function computeOne(
  tenantId: string,
  entityType: AiEntityType,
  vector: FeatureVector,
  entityId: string,
  config: TenantAiConfig,
): Promise<PredictionResult> {
  const scored =
    entityType === 'LEAD' ? scoreLead(vector, config.leadWeights) : scoreOpportunity(vector, config.opportunityWeights);

  const model = await loadActiveModel(tenantId, entityType === 'LEAD' ? 'LEAD_CONVERSION' : 'OPPORTUNITY_WIN').catch(() => null);

  // Every name the model expects must still exist in the current vector; a
  // renamed or removed feature would otherwise be silently projected as zero.
  const schemaIntact = model !== null && model.featureSchema.every((name) => vector.names.includes(name));

  if (model && schemaIntact && scored.confidence >= config.confidenceThreshold) {
    const probability = Math.round(model.predict(vector) * 100);
    return toResult(
      entityType,
      entityId,
      vector,
      // Risk is re-derived from the model's score; carrying over the rules
      // engine's band would contradict the probability shown beside it.
      { ...scored, probability, score: probability, riskLevel: riskForScore(probability, vector, entityType) },
      'MODEL',
      model.version,
      config.scoreBands,
      model.id,
    );
  }

  return toResult(entityType, entityId, vector, scored, 'RULES', null, config.scoreBands);
}

async function persist(tenantId: string, result: PredictionResult, inputHash: string, ttlHours: number): Promise<void> {
  const predictionType = result.entityType === 'LEAD' ? 'LEAD_CONVERSION' : 'OPPORTUNITY_WIN';
  await db.transaction(async (tx) => {
    // Expire the incumbent rather than deleting it — the unique index allows
    // exactly one live row, and the history is worth keeping.
    await tx
      .update(aiPredictions)
      .set({ expiresAt: new Date() })
      .where(
        and(
          eq(aiPredictions.tenantId, tenantId),
          eq(aiPredictions.entityType, result.entityType),
          eq(aiPredictions.entityId, result.entityId),
          eq(aiPredictions.predictionType, predictionType),
          isNull(aiPredictions.expiresAt),
        ),
      );

    const [created] = await tx
      .insert(aiPredictions)
      .values({
        tenantId,
        entityType: result.entityType,
        entityId: result.entityId,
        predictionType,
        score: result.score,
        probability: result.probability.toFixed(2),
        confidence: result.confidence.toFixed(2),
        riskLevel: result.riskLevel as 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL',
        recommendedAction: result.recommendedAction,
        recommendedReason: result.recommendedReason,
        source: result.source,
        modelVersionId: result.modelVersionId ?? null,
        inputHash,
      })
      .returning({ id: aiPredictions.id });

    if (result.factors.length > 0) {
      await tx.insert(aiPredictionFactors).values(
        result.factors.map((f, i) => ({
          tenantId,
          predictionId: created!.id,
          direction: f.direction,
          label: f.label,
          weight: f.weight.toFixed(2),
          detail: f.detail,
          sortOrder: i,
        })),
      );
    }
  });
}

/**
 * Confirms an entity id actually belongs to the calling tenant.
 *
 * The read paths are already tenant-filtered, so an id from another tenant
 * returns nothing rather than leaking — but "returns nothing" and "does not
 * exist" must not look the same to a caller, and any route that *writes*
 * against a client-supplied id (feedback) needs the check before it stores a
 * reference to a record the tenant does not own.
 */
export async function assertEntityInTenant(tenantId: string, entityType: AiEntityType, entityId: string): Promise<void> {
  const table = entityType === 'LEAD' ? sql`leads` : sql`opportunities`;
  const found = await db.execute<{ id: string }>(
    sql`select id from ${table} where id = ${entityId}::uuid and tenant_id = ${tenantId} and deleted_at is null limit 1`,
  );
  if (found.rows.length === 0) {
    throw new NotFoundError(entityType === 'LEAD' ? 'Lead' : 'Opportunity');
  }
}

export async function predictLead(tenantId: string, leadId: string, force = false): Promise<PredictionResult | null> {
  const config = await getTenantAiConfig(tenantId);
  if (!config.aiEnabled || !config.predictiveEnabled) return null;

  const [row] = await loadLeadFeatureRows(tenantId, [leadId]);
  if (!row) return null;
  // A converted or lost lead has its answer already; a 'likelihood to convert'
  // on top of it is noise at best and contradicts the record at worst.
  if (row.closed) return null;

  const vector = buildLeadFeatures(row);
  const inputHash = hashVector(vector);

  if (!force) {
    const cached = await readCached(tenantId, 'LEAD', leadId, inputHash, config.refreshFrequencyHours);
    if (cached) return cached;
  }

  const result = await computeOne(tenantId, 'LEAD', vector, leadId, config);
  await persist(tenantId, result, inputHash, config.refreshFrequencyHours);
  return result;
}

export async function predictOpportunity(tenantId: string, opportunityId: string, force = false): Promise<PredictionResult | null> {
  const config = await getTenantAiConfig(tenantId);
  if (!config.aiEnabled || !config.predictiveEnabled) return null;

  const [row] = await loadOpportunityFeatureRows(tenantId, [opportunityId]);
  if (!row) return null;
  // Same for a won or lost deal — showing a lost deal a win probability is worse
  // than showing nothing.
  if (row.closed) return null;

  const vector = buildOpportunityFeatures(row);
  const inputHash = hashVector(vector);

  if (!force) {
    const cached = await readCached(tenantId, 'OPPORTUNITY', opportunityId, inputHash, config.refreshFrequencyHours);
    if (cached) return cached;
  }

  const result = await computeOne(tenantId, 'OPPORTUNITY', vector, opportunityId, config);
  await persist(tenantId, result, inputHash, config.refreshFrequencyHours);
  return result;
}

/** Resolves a stored model id to its human-facing version number. */
async function versionNumberFor(modelVersionId: string | null): Promise<number | null> {
  if (!modelVersionId) return null;
  const [row] = await db
    .select({ version: aiModelVersions.version })
    .from(aiModelVersions)
    .where(eq(aiModelVersions.id, modelVersionId))
    .limit(1);
  return row?.version ?? null;
}

async function readCached(
  tenantId: string,
  entityType: AiEntityType,
  entityId: string,
  inputHash: string,
  ttlHours: number,
): Promise<PredictionResult | null> {
  const predictionType = entityType === 'LEAD' ? 'LEAD_CONVERSION' : 'OPPORTUNITY_WIN';
  const [row] = await db
    .select()
    .from(aiPredictions)
    .where(
      and(
        eq(aiPredictions.tenantId, tenantId),
        eq(aiPredictions.entityType, entityType),
        eq(aiPredictions.entityId, entityId),
        eq(aiPredictions.predictionType, predictionType),
        isNull(aiPredictions.expiresAt),
      ),
    )
    .limit(1);

  if (!row) return null;
  // Stale either because the inputs moved or because the TTL lapsed.
  if (row.inputHash !== inputHash) return null;
  const ageHours = (Date.now() - row.createdAt.getTime()) / 3_600_000;
  if (ageHours > ttlHours) return null;

  const factors = await db
    .select()
    .from(aiPredictionFactors)
    .where(eq(aiPredictionFactors.predictionId, row.id))
    .orderBy(aiPredictionFactors.sortOrder);

  // The stored row keeps the model's id; the card shows its version number.
  // Without this a cached model-sourced prediction reads "Trained model vnull".
  const modelVersion = await versionNumberFor(row.modelVersionId);

  const config = await getTenantAiConfig(tenantId);
  return {
    entityType,
    entityId,
    score: row.score ?? 0,
    band: classifyScore(row.score ?? 0, config.scoreBands),
    probability: Number(row.probability ?? 0),
    confidence: Number(row.confidence ?? 0),
    riskLevel: row.riskLevel ?? 'MEDIUM',
    source: row.source,
    recommendedAction: row.recommendedAction ?? '',
    recommendedReason: row.recommendedReason ?? '',
    modelVersion,
    factors: factors.map((f) => ({
      direction: f.direction,
      label: f.label,
      weight: Number(f.weight ?? 0),
      detail: f.detail ?? undefined,
    })),
    computedAt: row.createdAt,
  };
}

/**
 * Bulk scoring for list screens: one feature query for the whole page, then
 * cached rows reused and only the stale ones recomputed. This is what keeps an
 * AI column from turning a list into N+1 model calls.
 */
export async function predictMany(
  tenantId: string,
  entityType: AiEntityType,
  entityIds: string[],
): Promise<Map<string, PredictionResult>> {
  const out = new Map<string, PredictionResult>();
  if (entityIds.length === 0) return out;

  const config = await getTenantAiConfig(tenantId);
  if (!config.aiEnabled || !config.predictiveEnabled) return out;

  // Closed records are dropped rather than scored: a list showing a won deal a
  // 76% chance of winning, or a lost one 55%, reads as a broken product. Their
  // cells fall back to an em dash.
  const rows =
    entityType === 'LEAD'
      ? (await loadLeadFeatureRows(tenantId, entityIds))
          .filter((r) => !r.closed)
          .map((r) => ({ id: r.id, vector: buildLeadFeatures(r) }))
      : (await loadOpportunityFeatureRows(tenantId, entityIds))
          .filter((r) => !r.closed)
          .map((r) => ({ id: r.id, vector: buildOpportunityFeatures(r) }));

  const predictionType = entityType === 'LEAD' ? 'LEAD_CONVERSION' : 'OPPORTUNITY_WIN';
  const cachedRows = await db
    .select()
    .from(aiPredictions)
    .where(
      and(
        eq(aiPredictions.tenantId, tenantId),
        eq(aiPredictions.entityType, entityType),
        eq(aiPredictions.predictionType, predictionType),
        isNull(aiPredictions.expiresAt),
        inArray(aiPredictions.entityId, entityIds),
      ),
    );
  const cachedById = new Map(cachedRows.map((r) => [r.entityId, r]));

  // Resolve every referenced model to its version number in one query rather
  // than per row — a list page can hold fifty predictions.
  const referencedModelIds = [...new Set(cachedRows.map((r) => r.modelVersionId).filter((id): id is string => Boolean(id)))];
  const versionById = new Map<string, number>();
  if (referencedModelIds.length > 0) {
    const versionRows = await db
      .select({ id: aiModelVersions.id, version: aiModelVersions.version })
      .from(aiModelVersions)
      .where(inArray(aiModelVersions.id, referencedModelIds));
    for (const v of versionRows) versionById.set(v.id, v.version);
  }

  for (const { id, vector } of rows) {
    const inputHash = hashVector(vector);
    const cached = cachedById.get(id);
    const fresh =
      cached && cached.inputHash === inputHash && (Date.now() - cached.createdAt.getTime()) / 3_600_000 <= config.refreshFrequencyHours;

    if (fresh && cached) {
      out.set(id, {
        entityType,
        entityId: id,
        score: cached.score ?? 0,
        band: classifyScore(cached.score ?? 0, config.scoreBands),
        probability: Number(cached.probability ?? 0),
        confidence: Number(cached.confidence ?? 0),
        riskLevel: cached.riskLevel ?? 'MEDIUM',
        source: cached.source,
        recommendedAction: cached.recommendedAction ?? '',
        recommendedReason: cached.recommendedReason ?? '',
        modelVersion: cached.modelVersionId ? (versionById.get(cached.modelVersionId) ?? null) : null,
        factors: [],
        computedAt: cached.createdAt,
      });
      continue;
    }

    const result = await computeOne(tenantId, entityType, vector, id, config);
    await persist(tenantId, result, inputHash, config.refreshFrequencyHours);
    out.set(id, result);
  }

  return out;
}

/**
 * Fire-and-forget refresh, called after a write that could move a score.
 * Never awaited by the caller and never allowed to surface an error — a failed
 * prediction must not fail a lead update (§40).
 */
export function refreshPredictionInBackground(tenantId: string, entityType: AiEntityType, entityId: string): void {
  const run = entityType === 'LEAD' ? predictLead(tenantId, entityId, true) : predictOpportunity(tenantId, entityId, true);
  void run.catch((error: unknown) => {
    console.error('[ai_prediction_refresh_failed]', entityType, entityId, error);
  });
}
