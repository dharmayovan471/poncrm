import { z } from 'zod';
import { AI_ENTITY_TYPES, AI_FEEDBACK_VERDICTS, AI_MODEL_TYPES } from '../constants/ai';

export const aiScoreBandsSchema = z.object({
  cold: z.number().int().min(1).max(98),
  warm: z.number().int().min(2).max(99),
  hot: z.number().int().min(3).max(99),
});

export const aiFeatureWeightsSchema = z.object({
  expectedValue: z.number().min(0).max(100),
  temperature: z.number().min(0).max(100),
  stageProgress: z.number().min(0).max(100),
  followUpEngagement: z.number().min(0).max(100),
  recency: z.number().min(0).max(100),
  requirementClarity: z.number().min(0).max(100),
  contactability: z.number().min(0).max(100),
  ownership: z.number().min(0).max(100),
});

export const updateAiSettingsSchema = z
  .object({
    aiEnabled: z.boolean().optional(),
    predictiveEnabled: z.boolean().optional(),
    confidenceThreshold: z.number().min(0).max(100).optional(),
    refreshFrequencyHours: z.number().int().min(1).max(720).optional(),
    scoreBands: aiScoreBandsSchema.optional(),
    leadWeights: aiFeatureWeightsSchema.optional(),
    opportunityWeights: aiFeatureWeightsSchema.optional(),
  })
  /** Bands must strictly ascend or `classifyScore` would have unreachable bands. */
  .refine((v) => !v.scoreBands || (v.scoreBands.cold < v.scoreBands.warm && v.scoreBands.warm < v.scoreBands.hot), {
    message: 'Score bands must increase: cold < warm < hot',
    path: ['scoreBands'],
  });
export type UpdateAiSettingsInput = z.infer<typeof updateAiSettingsSchema>;

export const aiPredictionQuerySchema = z.object({
  entityType: z.enum(AI_ENTITY_TYPES),
  /** Comma-separated entity ids — lets a list screen fetch every row's prediction in one call. */
  entityIds: z.string().min(1).max(8000),
});
export type AiPredictionQuery = z.infer<typeof aiPredictionQuerySchema>;

export const trainModelSchema = z.object({
  modelType: z.enum(AI_MODEL_TYPES),
});
export type TrainModelInput = z.infer<typeof trainModelSchema>;

export const aiFeedbackSchema = z.object({
  entityType: z.enum(AI_ENTITY_TYPES),
  entityId: z.string().uuid(),
  verdict: z.enum(AI_FEEDBACK_VERDICTS),
  comment: z.string().max(500).optional(),
});
export type AiFeedbackInput = z.infer<typeof aiFeedbackSchema>;

/**
 * The catch-up scoring request. `max` is capped so a single call cannot be
 * turned into an unbounded job by the client.
 */
export const backfillSchema = z.object({
  entityType: z.enum(['LEAD', 'OPPORTUNITY']),
  max: z.number().int().min(1).max(500).default(250),
});

export type BackfillInput = z.infer<typeof backfillSchema>;
