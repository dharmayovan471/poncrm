import { desc, eq } from 'drizzle-orm';
import {
  DEFAULT_LEAD_WEIGHTS,
  DEFAULT_OPPORTUNITY_WEIGHTS,
  DEFAULT_PREDICTION_TTL_HOURS,
  DEFAULT_SCORE_BANDS,
  type AiFeatureWeights,
  type AiScoreBands,
  type UpdateAiSettingsInput,
} from '@pon/shared';
import { aiModelVersions, aiSettings, aiTrainingRuns, db } from '../../db';

/**
 * Per-tenant AI configuration. There is no existing tenant-settings table in
 * this codebase (checked — `tenant_setup_state` is explicitly documented as
 * step-tracking only), so this owns its own row per tenant, created lazily on
 * first read so a tenant never has to be seeded before AI works.
 */
export interface AiSettingsView {
  aiEnabled: boolean;
  predictiveEnabled: boolean;
  confidenceThreshold: number;
  refreshFrequencyHours: number;
  scoreBands: AiScoreBands;
  leadWeights: AiFeatureWeights;
  opportunityWeights: AiFeatureWeights;
  provider: string;
}

function toView(row: typeof aiSettings.$inferSelect | undefined): AiSettingsView {
  const weights = (row?.featureWeights ?? null) as { lead?: AiFeatureWeights; opportunity?: AiFeatureWeights } | null;
  return {
    aiEnabled: row?.aiEnabled ?? true,
    predictiveEnabled: row?.predictiveEnabled ?? true,
    confidenceThreshold: row ? Number(row.confidenceThreshold) : 60,
    refreshFrequencyHours: row?.refreshFrequencyHours ?? DEFAULT_PREDICTION_TTL_HOURS,
    scoreBands: (row?.scoreBands as AiScoreBands | null) ?? DEFAULT_SCORE_BANDS,
    leadWeights: weights?.lead ?? DEFAULT_LEAD_WEIGHTS,
    opportunityWeights: weights?.opportunity ?? DEFAULT_OPPORTUNITY_WEIGHTS,
    provider: row?.provider ?? 'SELF_HOSTED',
  };
}

export async function getAiSettings(tenantId: string): Promise<AiSettingsView> {
  const [row] = await db.select().from(aiSettings).where(eq(aiSettings.tenantId, tenantId)).limit(1);
  return toView(row);
}

export async function updateAiSettings(
  tenantId: string,
  input: UpdateAiSettingsInput,
  updatedBy: string,
): Promise<{ before: AiSettingsView; after: AiSettingsView }> {
  const [existing] = await db.select().from(aiSettings).where(eq(aiSettings.tenantId, tenantId)).limit(1);
  const before = toView(existing);

  // Weights are stored as one blob so lead and opportunity tuning stay together.
  const nextWeights = {
    lead: input.leadWeights ?? before.leadWeights,
    opportunity: input.opportunityWeights ?? before.opportunityWeights,
  };

  const values = {
    aiEnabled: input.aiEnabled ?? before.aiEnabled,
    predictiveEnabled: input.predictiveEnabled ?? before.predictiveEnabled,
    confidenceThreshold: (input.confidenceThreshold ?? before.confidenceThreshold).toFixed(2),
    refreshFrequencyHours: input.refreshFrequencyHours ?? before.refreshFrequencyHours,
    scoreBands: input.scoreBands ?? before.scoreBands,
    featureWeights: nextWeights,
    updatedBy,
    updatedAt: new Date(),
  };

  if (existing) {
    await db.update(aiSettings).set(values).where(eq(aiSettings.tenantId, tenantId));
  } else {
    await db.insert(aiSettings).values({ tenantId, createdBy: updatedBy, ...values });
  }

  return { before, after: await getAiSettings(tenantId) };
}

/** Model inventory + the most recent training attempt per type, for the settings screen. */
export async function listModels(tenantId: string) {
  const [versions, runs] = await Promise.all([
    db
      .select()
      .from(aiModelVersions)
      .where(eq(aiModelVersions.tenantId, tenantId))
      .orderBy(desc(aiModelVersions.trainedAt))
      .limit(20),
    db.select().from(aiTrainingRuns).where(eq(aiTrainingRuns.tenantId, tenantId)).orderBy(desc(aiTrainingRuns.startedAt)).limit(20),
  ]);

  return {
    versions: versions.map((v) => ({
      id: v.id,
      modelType: v.modelType,
      version: v.version,
      status: v.status,
      trainedAt: v.trainedAt,
      trainingRows: v.trainingRows,
      validationRows: v.validationRows,
      accuracy: v.accuracy === null ? null : Number(v.accuracy),
      precision: v.precision === null ? null : Number(v.precision),
      recall: v.recall === null ? null : Number(v.recall),
      f1: v.f1 === null ? null : Number(v.f1),
      auc: v.auc === null ? null : Number(v.auc),
      notes: v.notes,
    })),
    runs: runs.map((r) => ({
      id: r.id,
      modelType: r.modelType,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      gateResult: r.gateResult,
      rowsConsidered: r.rowsConsidered,
      rowsLabelled: r.rowsLabelled,
      message: r.message,
    })),
  };
}
