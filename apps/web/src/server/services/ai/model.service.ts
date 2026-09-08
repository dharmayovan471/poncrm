import * as tf from '@tensorflow/tfjs';
import { and, desc, eq, sql } from 'drizzle-orm';
import { MODEL_QUALITY_GATE, MODEL_TRAINING_GATE, type AiModelType } from '@pon/shared';
import { aiModelVersions, aiTrainingRuns, db } from '../../db';
import {
  buildLeadFeatures,
  buildOpportunityFeatures,
  LEAD_MODEL_FEATURE_NAMES,
  OPPORTUNITY_MODEL_FEATURE_NAMES,
  loadLeadFeatureRows,
  loadOpportunityTrainingRows,
  projectForModel,
  type FeatureVector,
} from './feature-extractor.service';

/**
 * Layer 2: a small per-tenant TensorFlow.js classifier.
 *
 * Deliberately conservative. A model only becomes ACTIVE if the tenant's own
 * history clears an explicit gate (enough labelled rows, enough of both
 * classes, enough populated features). Below the gate nothing is activated and
 * the reason is written to `ai_training_runs`, so "why is there no model?" is
 * always answerable from the UI rather than being a mystery.
 *
 * Uses the pure-JS tfjs build on purpose — `tfjs-node` ships a native
 * libtensorflow binary through an install script, which is exactly the class of
 * dependency that failed to package into this app's standalone build before.
 */

export type TrainingGateResult = 'PASSED' | 'INSUFFICIENT_DATA' | 'BELOW_QUALITY_BAR' | 'SUSPECTED_LEAKAGE';

export interface TrainingOutcome {
  gateResult: TrainingGateResult;
  message: string;
  rowsConsidered: number;
  rowsLabelled: number;
  modelVersionId?: string;
  metrics?: { accuracy: number; precision: number; recall: number; f1: number; auc: number };
}

interface LabelledSample {
  features: FeatureVector;
  label: 0 | 1;
}

/**
 * Lead labels come from `lead_statuses.behaviour`, never from `lost_at`.
 * A lead lost via its opportunity gets a LOST status but a NULL `lost_at`
 * (see moveOpportunityStage's back-settle), so keying off the timestamp would
 * silently drop a chunk of the negative class.
 */
async function loadLeadTrainingSet(tenantId: string): Promise<{ considered: number; samples: LabelledSample[] }> {
  // `asOf` is when the lead was decided, so its age and activity recency are
  // measured from that moment rather than from today. Leads have no stage
  // history, so `updated_at` is the last resort when neither outcome timestamp
  // was set (a lead lost via its opportunity has a NULL `lost_at`).
  const outcomes = await db.execute<{ id: string; behaviour: string; as_of: Date }>(sql`
    select l.id, s.behaviour, coalesce(l.converted_at, l.lost_at, l.updated_at) as as_of
    from leads l
    join lead_statuses s on s.id = l.lead_status_id
    where l.tenant_id = ${tenantId}
      and l.deleted_at is null
      and s.behaviour in ('CONVERTED', 'LOST')
  `);

  const outcomeById = new Map<string, { label: 0 | 1; asOf: Date }>();
  for (const row of outcomes.rows) {
    outcomeById.set(row.id, { label: row.behaviour === 'CONVERTED' ? 1 : 0, asOf: row.as_of });
  }

  const total = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from leads where tenant_id = ${tenantId} and deleted_at is null`,
  );

  if (outcomeById.size === 0) return { considered: Number(total.rows[0]?.n ?? 0), samples: [] };

  const rows = await loadLeadFeatureRows(tenantId, [...outcomeById.keys()]);
  const samples = rows
    .map((row) => {
      const outcome = outcomeById.get(row.id);
      return outcome === undefined ? null : { features: buildLeadFeatures(row, outcome.asOf), label: outcome.label };
    })
    .filter((s): s is LabelledSample => s !== null);

  return { considered: Number(total.rows[0]?.n ?? 0), samples };
}

/**
 * Opportunities train on their pre-close snapshot, not their current row — see
 * `loadOpportunityTrainingRows`. Using current state would feed the model the
 * closing stage, which is the answer written in a different column.
 */
async function loadOpportunityTrainingSet(tenantId: string): Promise<{ considered: number; samples: LabelledSample[] }> {
  const total = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from opportunities where tenant_id = ${tenantId} and deleted_at is null`,
  );

  const training = await loadOpportunityTrainingRows(tenantId);
  const samples: LabelledSample[] = training.map((t) => ({
    features: buildOpportunityFeatures(t.row, t.asOf),
    label: t.won ? 1 : 0,
  }));

  return { considered: Number(total.rows[0]?.n ?? 0), samples };
}

/** The gate. Explicit and reported, so refusing to train is a stated decision rather than silence. */
function checkGate(samples: LabelledSample[]): { ok: boolean; message: string } {
  if (samples.length < MODEL_TRAINING_GATE.minLabelledRows) {
    return {
      ok: false,
      message: `Needs at least ${MODEL_TRAINING_GATE.minLabelledRows} closed records to learn from; this tenant has ${samples.length}.`,
    };
  }
  const positives = samples.filter((s) => s.label === 1).length;
  const negatives = samples.length - positives;
  if (positives < MODEL_TRAINING_GATE.minPerClassRows || negatives < MODEL_TRAINING_GATE.minPerClassRows) {
    return {
      ok: false,
      message: `Needs at least ${MODEL_TRAINING_GATE.minPerClassRows} of each outcome; this tenant has ${positives} won and ${negatives} lost.`,
    };
  }
  return { ok: true, message: `Trained on ${samples.length} closed records (${positives} won, ${negatives} lost).` };
}

/**
 * The quality gate, applied to the trained model rather than to the data.
 *
 * Clearing the data gate only means there was enough history to attempt a fit.
 * Two failures still have to be caught: a model no better than chance (which
 * would replace the explainable rules engine with a worse black box), and a
 * model that scores implausibly well — on real sales data that is a leaked
 * feature, not skill, and shipping "100% accurate" to a customer would be worse
 * than shipping nothing.
 */
function checkQuality(auc: number, dataMessage: string): { ok: true } | { ok: false; gateResult: 'BELOW_QUALITY_BAR' | 'SUSPECTED_LEAKAGE'; message: string } {
  if (auc >= MODEL_QUALITY_GATE.maxAuc) {
    return {
      ok: false,
      gateResult: 'SUSPECTED_LEAKAGE',
      message: `Model scored AUC ${auc.toFixed(3)} on held-out data, which is too good to be genuine — a feature is almost certainly carrying the outcome. Not activated; the rules engine remains in use.`,
    };
  }
  if (auc < MODEL_QUALITY_GATE.minAuc) {
    return {
      ok: false,
      gateResult: 'BELOW_QUALITY_BAR',
      message: `${dataMessage} Model scored AUC ${auc.toFixed(3)}, below the ${MODEL_QUALITY_GATE.minAuc} needed to improve on the rules engine. Not activated; more history should help.`,
    };
  }
  return { ok: true };
}

function shuffled<T>(items: T[], seed = 42): T[] {
  // Fixed seed so the fold assignment is stable across retrains. The metrics
  // still move a little run to run — tfjs seeds its own weight initialisation —
  // so treat a reported AUC as accurate to roughly a couple of points, not exact.
  const copy = [...items];
  let state = seed;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    state = (state * 1103515245 + 12345) % 2147483648;
    const j = state % (i + 1);
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

function evaluate(actual: number[], predicted: number[]): { accuracy: number; precision: number; recall: number; f1: number; auc: number } {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  actual.forEach((a, i) => {
    const p = (predicted[i] ?? 0) >= 0.5 ? 1 : 0;
    if (a === 1 && p === 1) tp += 1;
    else if (a === 0 && p === 1) fp += 1;
    else if (a === 0 && p === 0) tn += 1;
    else fn += 1;
  });
  const accuracy = actual.length ? (tp + tn) / actual.length : 0;
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;

  // AUC via rank statistic (Mann-Whitney), which needs no threshold sweep.
  const pairs = actual.map((a, i) => ({ a, p: predicted[i] ?? 0 })).sort((x, y) => x.p - y.p);
  const positives = actual.filter((a) => a === 1).length;
  const negatives = actual.length - positives;
  let rankSum = 0;
  pairs.forEach((pair, idx) => {
    if (pair.a === 1) rankSum += idx + 1;
  });
  const auc = positives && negatives ? (rankSum - (positives * (positives + 1)) / 2) / (positives * negatives) : 0;

  return { accuracy, precision, recall, f1, auc };
}

const EPOCHS = 120;
const BATCH_SIZE = 16;
const CV_FOLDS = 5;

/**
 * Small net on purpose: a few hundred rows cannot support anything larger
 * without memorising, and this must train in-process within a request budget.
 * Defined once so the cross-validation folds and the shipped model are
 * unquestionably the same architecture.
 */
function buildNet(inputSize: number): tf.Sequential {
  const model = tf.sequential();
  model.add(tf.layers.dense({ inputShape: [inputSize], units: 12, activation: 'relu' }));
  model.add(tf.layers.dropout({ rate: 0.2 }));
  model.add(tf.layers.dense({ units: 6, activation: 'relu' }));
  model.add(tf.layers.dense({ units: 1, activation: 'sigmoid' }));
  model.compile({ optimizer: tf.train.adam(0.02), loss: 'binaryCrossentropy', metrics: ['accuracy'] });
  return model;
}

/**
 * k-fold cross-validation: every row is predicted exactly once by a model that
 * never saw it. The resulting out-of-fold predictions cover the whole dataset,
 * so the metrics rest on all of it rather than on one small slice.
 */
async function crossValidate(samples: LabelledSample[], featureNames: string[]) {
  const actual: number[] = [];
  const predicted: number[] = [];

  for (let fold = 0; fold < CV_FOLDS; fold += 1) {
    const validation = samples.filter((_, i) => i % CV_FOLDS === fold);
    const train = samples.filter((_, i) => i % CV_FOLDS !== fold);
    if (validation.length === 0 || train.length === 0) continue;

    const model = buildNet(featureNames.length);
    const xTrain = tf.tensor2d(train.map((s) => projectForModel(s.features, featureNames)));
    const yTrain = tf.tensor2d(train.map((s) => [s.label]));
    const xVal = tf.tensor2d(validation.map((s) => projectForModel(s.features, featureNames)));

    try {
      await model.fit(xTrain, yTrain, { epochs: EPOCHS, batchSize: BATCH_SIZE, shuffle: true, verbose: 0 });
      const out = model.predict(xVal) as tf.Tensor;
      const fold_predictions = Array.from(out.dataSync());
      out.dispose();
      validation.forEach((s, i) => {
        actual.push(s.label);
        predicted.push(fold_predictions[i] ?? 0);
      });
    } finally {
      xTrain.dispose();
      yTrain.dispose();
      xVal.dispose();
      model.dispose();
    }
  }

  return evaluate(actual, predicted);
}

export async function trainModel(tenantId: string, modelType: AiModelType, triggeredBy?: string): Promise<TrainingOutcome> {
  const { considered, samples } =
    modelType === 'LEAD_CONVERSION' ? await loadLeadTrainingSet(tenantId) : await loadOpportunityTrainingSet(tenantId);

  const gate = checkGate(samples);
  if (!gate.ok) {
    await db.insert(aiTrainingRuns).values({
      tenantId,
      modelType,
      finishedAt: new Date(),
      gateResult: 'INSUFFICIENT_DATA',
      rowsConsidered: considered,
      rowsLabelled: samples.length,
      message: gate.message,
      triggeredBy,
    });
    return { gateResult: 'INSUFFICIENT_DATA', message: gate.message, rowsConsidered: considered, rowsLabelled: samples.length };
  }

  const featureNames = modelType === 'LEAD_CONVERSION' ? LEAD_MODEL_FEATURE_NAMES : OPPORTUNITY_MODEL_FEATURE_NAMES;
  const ordered = shuffled(samples);

  // Metrics come from k-fold cross-validation, not a single hold-out split.
  // With a hundred-odd rows a 20% hold-out is ~21 records: enough for a lucky
  // run to score a perfect AUC and be mistaken for a good model (it happened).
  // Cross-validation scores every row exactly once, on a fold it did not train
  // on, so the number the quality gate judges is one worth judging.
  const metrics = await crossValidate(ordered, featureNames);

  // The shipped model is then fit on all the data — the folds were for
  // measurement, this is the one that serves predictions.
  const model = buildNet(featureNames.length);
  const xTrain = tf.tensor2d(ordered.map((s) => projectForModel(s.features, featureNames)));
  const yTrain = tf.tensor2d(ordered.map((s) => [s.label]));

  try {
    await model.fit(xTrain, yTrain, { epochs: EPOCHS, batchSize: BATCH_SIZE, shuffle: true, verbose: 0 });

    // Second gate: the data was sufficient, but is the resulting model worth
    // trusting? A model that cannot beat the rules engine, or one that looks
    // too good to be honest, is recorded as FAILED and never activated — the
    // rules engine keeps serving and the settings screen says why.
    const quality = checkQuality(metrics.auc, gate.message);
    if (!quality.ok) {
      await db.insert(aiTrainingRuns).values({
        tenantId,
        modelType,
        finishedAt: new Date(),
        gateResult: quality.gateResult,
        rowsConsidered: considered,
        rowsLabelled: samples.length,
        message: quality.message,
        triggeredBy,
      });
      return {
        gateResult: quality.gateResult,
        message: quality.message,
        rowsConsidered: considered,
        rowsLabelled: samples.length,
        metrics,
      };
    }

    const weights = model.getWeights().map((w) => ({ shape: w.shape, data: Array.from(w.dataSync()) }));

    const [{ nextVersion }] = (
      await db.execute<{ nextVersion: number }>(sql`
        select coalesce(max(version), 0) + 1 as "nextVersion"
        from ai_model_versions
        where tenant_id = ${tenantId} and model_type = ${modelType}
      `)
    ).rows as [{ nextVersion: number }];

    const modelVersionId = await db.transaction(async (tx) => {
      // Only one ACTIVE model per tenant per type (enforced by a partial unique
      // index too) — retire the incumbent in the same transaction.
      await tx
        .update(aiModelVersions)
        .set({ status: 'SUPERSEDED' })
        .where(and(eq(aiModelVersions.tenantId, tenantId), eq(aiModelVersions.modelType, modelType), eq(aiModelVersions.status, 'ACTIVE')));

      const [created] = await tx
        .insert(aiModelVersions)
        .values({
          tenantId,
          modelType,
          version: Number(nextVersion),
          status: 'ACTIVE',
          trainedAt: new Date(),
          trainingRows: ordered.length,
          // Cross-validation scores every row out-of-fold, so the whole set was
          // validation as well as training.
          validationRows: ordered.length,
          accuracy: metrics.accuracy.toFixed(4),
          precision: metrics.precision.toFixed(4),
          recall: metrics.recall.toFixed(4),
          f1: metrics.f1.toFixed(4),
          auc: metrics.auc.toFixed(4),
          featureSchema: featureNames,
          weights,
          notes: gate.message,
        })
        .returning({ id: aiModelVersions.id });

      await tx.insert(aiTrainingRuns).values({
        tenantId,
        modelType,
        finishedAt: new Date(),
        gateResult: 'PASSED',
        rowsConsidered: considered,
        rowsLabelled: samples.length,
        message: gate.message,
        modelVersionId: created!.id,
        triggeredBy,
      });

      return created!.id;
    });

    const message = `${gate.message} ${CV_FOLDS}-fold cross-validated AUC ${metrics.auc.toFixed(3)}.`;
    return { gateResult: 'PASSED', message, rowsConsidered: considered, rowsLabelled: samples.length, modelVersionId, metrics };
  } finally {
    // tfjs tensors are not garbage collected — leaking them would grow the
    // server's memory on every training run. (The fold tensors are disposed
    // inside crossValidate.)
    xTrain.dispose();
    yTrain.dispose();
    model.dispose();
  }
}

export interface ActiveModel {
  id: string;
  version: number;
  featureSchema: string[];
  /** Takes a full feature vector and projects it to the schema this model was trained on. */
  predict: (vector: FeatureVector) => number;
}

/**
 * Rebuilds a model from its stored weights, cached so a list scoring pass builds
 * it once rather than per row.
 *
 * Keyed by tenant+type rather than by model id, and the entry is discarded as
 * soon as the database names a different active version. Keying by id meant a
 * superseded model stayed in the map forever and the cache could only be
 * corrected by an explicit `clearModelCache()` — which is unreliable the moment
 * training and serving happen in different processes (or different module
 * instances under a dev-server reload). This way the cache cannot outlive the
 * row it describes.
 */
const modelCache = new Map<string, ActiveModel>();

export async function loadActiveModel(tenantId: string, modelType: AiModelType): Promise<ActiveModel | null> {
  const [row] = await db
    .select()
    .from(aiModelVersions)
    .where(and(eq(aiModelVersions.tenantId, tenantId), eq(aiModelVersions.modelType, modelType), eq(aiModelVersions.status, 'ACTIVE')))
    .orderBy(desc(aiModelVersions.version))
    .limit(1);

  if (!row || !row.weights || !row.featureSchema) return null;

  const cacheKey = `${tenantId}:${modelType}`;
  const cached = modelCache.get(cacheKey);
  // Reuse only if it still describes the version the database considers active.
  if (cached && cached.id === row.id) return cached;

  const featureSchema = row.featureSchema as string[];
  const stored = row.weights as Array<{ shape: number[]; data: number[] }>;

  const model = tf.sequential();
  model.add(tf.layers.dense({ inputShape: [featureSchema.length], units: 12, activation: 'relu' }));
  model.add(tf.layers.dropout({ rate: 0.2 }));
  model.add(tf.layers.dense({ units: 6, activation: 'relu' }));
  model.add(tf.layers.dense({ units: 1, activation: 'sigmoid' }));
  model.setWeights(stored.map((w) => tf.tensor(w.data, w.shape as number[])));

  const active: ActiveModel = {
    id: row.id,
    version: row.version,
    featureSchema,
    predict: (vector: FeatureVector) => {
      // Project by name, not position: the stored schema is the contract, and a
      // feature added to the extractor later must not silently shift the columns
      // an existing model was trained on.
      const input = tf.tensor2d([projectForModel(vector, featureSchema)]);
      try {
        const out = model.predict(input) as tf.Tensor;
        const [p] = Array.from(out.dataSync());
        out.dispose();
        return p ?? 0;
      } finally {
        input.dispose();
      }
    },
  };

  modelCache.set(cacheKey, active);
  return active;
}

/** Called after training so the next prediction picks up the new weights rather than a stale cache entry. */
export function clearModelCache(): void {
  modelCache.clear();
}
