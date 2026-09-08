import {
  DEFAULT_LEAD_WEIGHTS,
  DEFAULT_OPPORTUNITY_WEIGHTS,
  type AiFeatureWeights,
  type AiRiskLevel,
} from '@pon/shared';
import { featureCoverage, type FeatureVector } from './feature-extractor.service';

/**
 * Layer 1: a deterministic, fully explainable scoring engine.
 *
 * This exists because a trained model cannot be honest on day one — a new
 * tenant has no history, and even an established one may have sparse data. A
 * transparent weighted score works immediately, always explains itself, and
 * gives the model something to be measured against later.
 *
 * Pure functions only: same input, same output, no I/O. That is what makes it
 * testable and what lets the API layer cache the result by input hash.
 */

export interface ScoreFactor {
  direction: 'POSITIVE' | 'NEGATIVE';
  label: string;
  /** Points this factor contributed (positive) or forfeited (negative). */
  weight: number;
  detail?: string;
}

export interface ScoreResult {
  score: number;
  probability: number;
  confidence: number;
  riskLevel: AiRiskLevel;
  factors: ScoreFactor[];
}

/** Maps a feature name onto the weight bucket it belongs to. */
const LEAD_FEATURE_TO_WEIGHT: Record<string, keyof AiFeatureWeights> = {
  expectedValueNorm: 'expectedValue',
  temperatureRank: 'temperature',
  stageProbability: 'stageProgress',
  followUpCountNorm: 'followUpEngagement',
  followUpCompletionRate: 'followUpEngagement',
  daysSinceCreatedNorm: 'recency',
  daysSinceActivityNorm: 'recency',
  requirementCountNorm: 'requirementClarity',
  hasContactChannel: 'contactability',
  hasOwner: 'ownership',
  hasSource: 'contactability',
  priorityRank: 'temperature',
};

const OPPORTUNITY_FEATURE_TO_WEIGHT: Record<string, keyof AiFeatureWeights> = {
  expectedValueNorm: 'expectedValue',
  stageProbability: 'stageProgress',
  stageProgressNorm: 'stageProgress',
  followUpCountNorm: 'followUpEngagement',
  followUpCompletionRate: 'followUpEngagement',
  daysInCurrentStageNorm: 'recency',
  daysSinceCreatedNorm: 'recency',
  daysToClosingNorm: 'recency',
  requirementCountNorm: 'requirementClarity',
  hasOwner: 'ownership',
  hasCustomer: 'contactability',
};

/** Human-readable labels, so an explanation never leaks a feature variable name. */
const FEATURE_LABELS: Record<string, string> = {
  expectedValueNorm: 'Expected value',
  temperatureRank: 'Lead temperature',
  stageProbability: 'Pipeline stage probability',
  stageProgressNorm: 'Stage progression',
  followUpCountNorm: 'Follow-up activity',
  followUpCompletionRate: 'Follow-ups completed',
  daysSinceCreatedNorm: 'Recently created',
  daysSinceActivityNorm: 'Recent activity',
  daysInCurrentStageNorm: 'Recent stage movement',
  daysToClosingNorm: 'Closing date approaching',
  requirementCountNorm: 'Requirement clarity',
  hasContactChannel: 'Contact details on file',
  hasOwner: 'Assigned owner',
  hasCustomer: 'Linked customer account',
  hasSource: 'Known lead source',
  priorityRank: 'Priority',
};

/**
 * The actual figure behind a factor, so a reason reads "Expected value —
 * ₹1,000" rather than a bare "Expected value" the reader has to go and look up.
 * Returns undefined where there is no number worth showing.
 */
function describeFeature(name: string, raw: Record<string, number | string | null>): string | undefined {
  const num = (key: string): number | null => (typeof raw[key] === 'number' ? (raw[key] as number) : null);
  const days = (value: number | null, suffix: string) => (value === null ? undefined : `${value} day${value === 1 ? '' : 's'} ${suffix}`);

  switch (name) {
    case 'expectedValueNorm': {
      const v = num('expectedValue');
      return v === null ? undefined : v.toLocaleString('en-IN', { maximumFractionDigits: 0 });
    }
    case 'stageProbability': {
      // Leads carry the stage's percentage; opportunities carry the deal's own.
      const v = num('stageProbabilityPercent') ?? num('probabilityPercent');
      return v === null ? undefined : `${v}%`;
    }
    case 'followUpCountNorm': {
      const total = num('followUpTotal');
      return total === null ? undefined : `${total} logged`;
    }
    case 'followUpCompletionRate': {
      const total = num('followUpTotal');
      const done = num('followUpCompleted');
      return total ? `${done ?? 0} of ${total} completed` : undefined;
    }
    case 'daysSinceCreatedNorm':
      return days(num('daysSinceCreated'), 'old');
    case 'daysSinceActivityNorm':
      return days(num('daysSinceActivity'), 'since last activity');
    case 'daysInCurrentStageNorm':
      return days(num('daysInStage'), 'in this stage');
    case 'daysToClosingNorm': {
      const v = num('daysToClosing');
      if (v === null) return undefined;
      return v < 0 ? `${Math.abs(v)} days overdue` : `closes in ${v} days`;
    }
    case 'requirementCountNorm': {
      const v = num('requirementCount');
      return v === null ? undefined : `${v} recorded`;
    }
    case 'temperatureRank':
      return typeof raw['temperatureCode'] === 'string' ? (raw['temperatureCode'] as string) : undefined;
    case 'priorityRank':
      return typeof raw['priority'] === 'string' ? (raw['priority'] as string) : undefined;
    default:
      return undefined;
  }
}

function scoreVector(
  vector: FeatureVector,
  weights: AiFeatureWeights,
  featureToWeight: Record<string, keyof AiFeatureWeights>,
): { score: number; factors: ScoreFactor[] } {
  // Each weight bucket is shared across the features that feed it, so adding a
  // feature to a bucket never silently inflates that bucket's influence.
  const bucketCounts = new Map<keyof AiFeatureWeights, number>();
  for (const name of vector.names) {
    const bucket = featureToWeight[name];
    if (bucket) bucketCounts.set(bucket, (bucketCounts.get(bucket) ?? 0) + 1);
  }

  let earned = 0;
  let available = 0;
  const factors: ScoreFactor[] = [];

  vector.names.forEach((name, index) => {
    const bucket = featureToWeight[name];
    if (!bucket) return;
    const share = (weights[bucket] ?? 0) / (bucketCounts.get(bucket) ?? 1);
    if (share <= 0) return;

    // A missing feature neither earns nor counts against the total — it just
    // shrinks what the score could have been measured from, which is what
    // `confidence` then reports.
    if (!vector.present[name]) return;

    const value = vector.values[index] ?? 0;
    const points = share * value;
    earned += points;
    available += share;

    const label = FEATURE_LABELS[name] ?? name;
    const detail = describeFeature(name, vector.raw);
    if (value >= 0.6) {
      factors.push({ direction: 'POSITIVE', label, weight: Number(points.toFixed(1)), detail });
    } else if (value <= 0.25) {
      factors.push({ direction: 'NEGATIVE', label, weight: Number((share - points).toFixed(1)), detail });
    }
  });

  // Scale to what was actually measurable, so a sparse record is not punished
  // for fields nobody filled in — it is reported as lower confidence instead.
  const score = available > 0 ? Math.round((earned / available) * 100) : 0;
  return { score, factors };
}

/**
 * Risk is about a record being *in trouble*, not about it being *incompletely
 * filled in*.
 *
 * The previous rule derived risk from the score, and the score is driven mostly
 * by how many fields are populated. On real data that flagged 92% of the
 * pipeline as HIGH risk — which tells nobody anything, because if everything is
 * at risk then nothing is. Worse, it dressed a data-entry observation up as a
 * commercial judgement.
 *
 * So risk now keys off warning signs we can actually observe — a deal that has
 * stopped moving, one whose closing date has passed, one the model rates as
 * unlikely. Absence of those signs is LOW. And when there is too little to judge
 * by, the answer is UNKNOWN rather than a guess: "I can't tell" is a legitimate
 * output, and far more useful than a confident HIGH nobody can act on.
 *
 * Data completeness is still surfaced — through `confidence` and the recommended
 * action ("Assign an owner") — just not disguised as risk.
 */
function riskFromSignals(input: {
  probability: number;
  coverage: number;
  /** Days since the deal last moved stage, or since a lead's last activity. */
  daysStalled: number | null;
  /** Negative once the expected closing date has passed. Opportunities only. */
  daysToClosing: number | null;
}): AiRiskLevel {
  const { probability, coverage, daysStalled, daysToClosing } = input;

  // Nothing to judge trajectory by, or barely any data at all.
  if (coverage < 0.25 || (daysStalled === null && daysToClosing === null)) return 'UNKNOWN';

  const overdue = daysToClosing !== null && daysToClosing < 0;
  const badlyStalled = daysStalled !== null && daysStalled >= 60;
  const stalled = daysStalled !== null && daysStalled >= 30;
  const unlikely = probability < 30;

  if (overdue && (badlyStalled || unlikely)) return 'CRITICAL';
  if (overdue || badlyStalled) return 'HIGH';
  if (stalled || unlikely) return 'MEDIUM';
  return 'LOW';
}

/**
 * Re-derives the risk band for a score the rules engine did not produce.
 *
 * When a trained model supplies the probability, the rules engine's own
 * `riskLevel` was computed from a different number and no longer agrees with
 * what the card shows — which is how a deal ended up displaying "HOT, 70% to
 * win" and "HIGH RISK" side by side. Risk is recomputed from the score actually
 * being displayed, using the same thresholds and the same staleness signal.
 */
/** The same warning signs, re-read for a probability the model produced rather than the rules engine. */
export function riskForScore(probability: number, vector: FeatureVector, entityType: 'LEAD' | 'OPPORTUNITY'): AiRiskLevel {
  const num = (key: string): number | null => (typeof vector.raw[key] === 'number' ? (vector.raw[key] as number) : null);
  return riskFromSignals({
    probability,
    coverage: featureCoverage(vector),
    daysStalled: entityType === 'LEAD' ? num('daysSinceActivity') : num('daysInStage'),
    // A lead has no closing date to run past.
    daysToClosing: entityType === 'LEAD' ? null : num('daysToClosing'),
  });
}

/**
 * Confidence is about how much we actually knew, not how high the score was.
 * A 90 built from two populated fields is not a confident 90.
 */
function confidenceFromCoverage(coverage: number): number {
  return Math.round(clamp(coverage, 0.1, 1) * 100);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function scoreLead(vector: FeatureVector, weights: AiFeatureWeights = DEFAULT_LEAD_WEIGHTS): ScoreResult {
  const { score, factors } = scoreVector(vector, weights, LEAD_FEATURE_TO_WEIGHT);
  const coverage = featureCoverage(vector);
  const daysSinceActivity = vector.raw.daysSinceActivity as number | null;

  const ordered = factors.sort((a, b) => b.weight - a.weight).slice(0, 6);
  if (!vector.present.followUpCountNorm) {
    ordered.push({ direction: 'NEGATIVE', label: 'No follow-up scheduled', weight: 0, detail: 'Nothing planned with this lead yet' });
  }

  return {
    score,
    // For leads the score is a conversion-likelihood proxy, not a calibrated
    // probability — the trained model replaces this once one exists.
    probability: score,
    confidence: confidenceFromCoverage(coverage),
    riskLevel: riskFromSignals({ probability: score, coverage, daysStalled: daysSinceActivity, daysToClosing: null }),
    factors: ordered,
  };
}

export function scoreOpportunity(
  vector: FeatureVector,
  weights: AiFeatureWeights = DEFAULT_OPPORTUNITY_WEIGHTS,
): ScoreResult {
  const { score, factors } = scoreVector(vector, weights, OPPORTUNITY_FEATURE_TO_WEIGHT);
  const coverage = featureCoverage(vector);
  const daysInStage = vector.raw.daysInStage as number | null;
  const daysToClosing = vector.raw.daysToClosing as number | null;

  const ordered = factors.sort((a, b) => b.weight - a.weight).slice(0, 6);
  if (daysInStage !== null && daysInStage >= 14) {
    ordered.push({
      direction: 'NEGATIVE',
      label: 'Stage is ageing',
      weight: 0,
      detail: `No stage movement for ${daysInStage} days`,
    });
  }
  if (daysToClosing !== null && daysToClosing < 0) {
    ordered.push({
      direction: 'NEGATIVE',
      label: 'Closing date passed',
      weight: 0,
      detail: `Expected close was ${Math.abs(daysToClosing)} days ago`,
    });
  }

  return {
    score,
    probability: score,
    confidence: confidenceFromCoverage(coverage),
    riskLevel: riskFromSignals({ probability: score, coverage, daysStalled: daysInStage, daysToClosing }),
    factors: ordered,
  };
}
