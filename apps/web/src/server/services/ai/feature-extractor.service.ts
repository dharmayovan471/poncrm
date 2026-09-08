import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../../db';

/**
 * Turns a lead or opportunity into a normalised feature vector.
 *
 * ONE source of truth, used by both the scoring engine and model training, so
 * the two can never drift apart — a model trained on a differently-shaped
 * vector than it is later fed would produce silent nonsense.
 *
 * Every feature is normalised to 0..1 and every one has an explicit "missing"
 * path. That matters here more than usual: on real tenant data most optional
 * fields are empty (2 of 726 leads have an activity logged), so a feature set
 * that assumed rich data would score almost everything as zero.
 */
export interface FeatureVector {
  /** Ordered names — persisted with a trained model so inference can rebuild the same vector. */
  readonly names: string[];
  readonly values: number[];
  /** Which features were actually present, for confidence and explainability. */
  readonly present: Record<string, boolean>;
  /** Raw values kept for human-readable explanations ("expected value ₹8.4L"). */
  readonly raw: Record<string, number | string | null>;
}

export const LEAD_FEATURE_NAMES = [
  'expectedValueNorm',
  'temperatureRank',
  'stageProbability',
  'followUpCountNorm',
  'followUpCompletionRate',
  'daysSinceCreatedNorm',
  'daysSinceActivityNorm',
  'requirementCountNorm',
  'hasContactChannel',
  'hasOwner',
  'hasSource',
  'priorityRank',
] as const;

/**
 * What the lead *model* is allowed to see — the full vector minus `stageProbability`.
 *
 * A lead's stage is not a predictor of its outcome, it *is* its outcome: every
 * converted lead sits in "Closed Won" (100%) and every lost one in "Closed Lost"
 * (0%). Unlike opportunities there is no lead stage history to reconstruct an
 * honest pre-close snapshot from, so the feature cannot be repaired for training
 * and is withheld from the model entirely.
 *
 * The rules engine keeps using it, where it is perfectly legitimate: for an
 * *open* lead the stage is a real, known signal rather than a leaked answer.
 */
export const LEAD_MODEL_FEATURE_NAMES: string[] = LEAD_FEATURE_NAMES.filter((n) => n !== 'stageProbability');

export const OPPORTUNITY_FEATURE_NAMES = [
  'expectedValueNorm',
  'stageProbability',
  'stageProgressNorm',
  'followUpCountNorm',
  'followUpCompletionRate',
  'daysInCurrentStageNorm',
  'daysSinceCreatedNorm',
  'daysToClosingNorm',
  'requirementCountNorm',
  'hasOwner',
  'hasCustomer',
] as const;

/**
 * Opportunities keep their whole vector, because `opportunity_stage_history`
 * lets training rebuild the state as it stood *before* the closing move — the
 * stage the deal was actually in while its fate was still open. That is a real
 * signal (Negotiation closes 43-1 in favour of won; New Lead 23-40 against)
 * rather than a restatement of the label.
 */
export const OPPORTUNITY_MODEL_FEATURE_NAMES: string[] = [...OPPORTUNITY_FEATURE_NAMES];

/** Picks the named subset of a vector, in the model's own feature order. */
export function projectForModel(vector: FeatureVector, names: string[]): number[] {
  return names.map((name) => {
    const idx = vector.names.indexOf(name);
    return idx === -1 ? 0 : (vector.values[idx] ?? 0);
  });
}

/** Squashes an unbounded positive quantity into 0..1 without a hard ceiling distorting the top end. */
function saturate(value: number, midpoint: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value / (value + midpoint);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Raw `db.execute` rows hand back timestamps as strings, so coerce rather than trust the declared type. */
function asDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function daysBetween(from: Date | string | null, to: Date | string = new Date()): number | null {
  const start = asDate(from);
  const end = asDate(to) ?? new Date();
  if (!start) return null;
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 86_400_000));
}

/** Temperature is a tenant-defined master, so rank by its code rather than assuming an id. */
function temperatureRank(code: string | null): number | null {
  if (!code) return null;
  const upper = code.toUpperCase();
  if (upper.includes('HOT')) return 1;
  if (upper.includes('WARM')) return 0.6;
  if (upper.includes('COLD')) return 0.2;
  return null;
}

function priorityRank(priority: string | null): number | null {
  if (!priority) return null;
  return { LOW: 0.25, MEDIUM: 0.6, HIGH: 1 }[priority] ?? null;
}

export interface LeadFeatureRow {
  id: string;
  createdAt: Date;
  expectedValue: string | null;
  priority: string | null;
  temperatureCode: string | null;
  stageProbability: string | null;
  leadSourceId: string | null;
  assignedTo: string | null;
  email: string | null;
  mobile: string | null;
  followUpTotal: number;
  followUpCompleted: number;
  lastActivityAt: Date | null;
  requirementCount: number;
  /** Already converted or lost — its outcome is known, so there is nothing to predict. */
  closed: boolean;
}

/**
 * Pulls every lead's feature inputs in one query. Written as correlated
 * subqueries in the same style as `listLeads`, so scoring a whole list costs
 * one round trip rather than one per row.
 */
export async function loadLeadFeatureRows(tenantId: string, leadIds?: string[]): Promise<LeadFeatureRow[]> {
  const idFilter = leadIds?.length
    ? sql`and l.id in (${sql.join(leadIds.map((id) => sql`${id}::uuid`), sql`, `)})`
    : sql``;

  const rows = await db.execute<{
    id: string;
    created_at: Date;
    expected_value: string | null;
    priority: string | null;
    temperature_code: string | null;
    stage_probability: string | null;
    lead_source_id: string | null;
    assigned_to: string | null;
    email: string | null;
    mobile: string | null;
    follow_up_total: number;
    follow_up_completed: number;
    last_activity_at: Date | null;
    requirement_count: number;
    closed: boolean;
  }>(sql`
    select
      l.id,
      l.created_at,
      l.expected_value,
      l.priority::text as priority,
      t.code as temperature_code,
      st.probability_percent as stage_probability,
      l.lead_source_id,
      l.assigned_to,
      l.email,
      l.mobile,
      (select count(*) from lead_follow_ups f where f.lead_id = l.id)::int as follow_up_total,
      (select count(*) from lead_follow_ups f where f.lead_id = l.id and f.status = 'COMPLETED')::int as follow_up_completed,
      (select max(a.activity_date) from lead_activities a where a.lead_id = l.id) as last_activity_at,
      (select count(*) from product_requirements pr where pr.lead_id = l.id and pr.deleted_at is null)::int as requirement_count,
      coalesce(ls.behaviour in ('CONVERTED', 'LOST'), false) as closed
    from leads l
    left join lead_temperatures t on t.id = l.lead_temperature_id
    left join lead_statuses ls on ls.id = l.lead_status_id
    left join lead_stages st on st.id = l.lead_stage_id
    where l.tenant_id = ${tenantId} and l.deleted_at is null
    ${idFilter}
  `);

  return rows.rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    expectedValue: r.expected_value,
    priority: r.priority,
    temperatureCode: r.temperature_code,
    stageProbability: r.stage_probability,
    leadSourceId: r.lead_source_id,
    assignedTo: r.assigned_to,
    email: r.email,
    mobile: r.mobile,
    followUpTotal: Number(r.follow_up_total ?? 0),
    followUpCompleted: Number(r.follow_up_completed ?? 0),
    lastActivityAt: r.last_activity_at,
    requirementCount: Number(r.requirement_count ?? 0),
    closed: Boolean(r.closed),
  }));
}

/**
 * `asOf` anchors every age-based feature to a point in time. Inference passes
 * "now"; training passes the moment the record closed, so a deal that was
 * decided two years ago is described as it looked *then* rather than as a
 * two-year-old artefact — otherwise the model learns that old records lose.
 */
export function buildLeadFeatures(row: LeadFeatureRow, asOf: Date | string = new Date()): FeatureVector {
  const expectedValue = row.expectedValue === null ? null : Number(row.expectedValue);
  const temperature = temperatureRank(row.temperatureCode);
  const priority = priorityRank(row.priority);
  const stageProb = row.stageProbability === null ? null : Number(row.stageProbability) / 100;
  const daysSinceCreated = daysBetween(row.createdAt, asOf);
  const daysSinceActivity = daysBetween(row.lastActivityAt, asOf);
  const hasContact = Boolean(row.email || row.mobile);

  const present: Record<string, boolean> = {
    expectedValueNorm: expectedValue !== null && expectedValue > 0,
    temperatureRank: temperature !== null,
    stageProbability: stageProb !== null,
    followUpCountNorm: row.followUpTotal > 0,
    followUpCompletionRate: row.followUpTotal > 0,
    daysSinceCreatedNorm: daysSinceCreated !== null,
    daysSinceActivityNorm: daysSinceActivity !== null,
    requirementCountNorm: row.requirementCount > 0,
    hasContactChannel: hasContact,
    hasOwner: Boolean(row.assignedTo),
    hasSource: Boolean(row.leadSourceId),
    priorityRank: priority !== null,
  };

  const values = [
    saturate(expectedValue ?? 0, 500_000),
    temperature ?? 0,
    stageProb ?? 0,
    saturate(row.followUpTotal, 3),
    row.followUpTotal > 0 ? clamp01(row.followUpCompleted / row.followUpTotal) : 0,
    // Freshness: a lead created today scores 1, decaying over ~60 days.
    daysSinceCreated === null ? 0 : 1 - saturate(daysSinceCreated, 60),
    daysSinceActivity === null ? 0 : 1 - saturate(daysSinceActivity, 21),
    saturate(row.requirementCount, 2),
    hasContact ? 1 : 0,
    row.assignedTo ? 1 : 0,
    row.leadSourceId ? 1 : 0,
    priority ?? 0,
  ];

  return {
    names: [...LEAD_FEATURE_NAMES],
    values,
    present,
    raw: {
      expectedValue: expectedValue,
      temperatureCode: row.temperatureCode,
      stageProbabilityPercent: row.stageProbability === null ? null : Number(row.stageProbability),
      followUpTotal: row.followUpTotal,
      followUpCompleted: row.followUpCompleted,
      daysSinceCreated,
      daysSinceActivity,
      requirementCount: row.requirementCount,
      priority: row.priority,
    },
  };
}

export interface OpportunityFeatureRow {
  id: string;
  createdAt: Date;
  expectedValue: string | null;
  probabilityPercent: string | null;
  stageProbability: string | null;
  stageSortOrder: number | null;
  maxStageSortOrder: number | null;
  expectedClosingDate: string | null;
  assignedTo: string | null;
  customerId: string | null;
  followUpTotal: number;
  followUpCompleted: number;
  lastStageMoveAt: Date | null;
  requirementCount: number;
  /** Already won or lost — its outcome is known, so there is nothing to predict. */
  closed: boolean;
}

export async function loadOpportunityFeatureRows(tenantId: string, opportunityIds?: string[]): Promise<OpportunityFeatureRow[]> {
  const idFilter = opportunityIds?.length
    ? sql`and o.id in (${sql.join(opportunityIds.map((id) => sql`${id}::uuid`), sql`, `)})`
    : sql``;

  const rows = await db.execute<{
    id: string;
    created_at: Date;
    expected_value: string | null;
    probability_percent: string | null;
    stage_probability: string | null;
    stage_sort_order: number | null;
    max_stage_sort_order: number | null;
    expected_closing_date: string | null;
    assigned_to: string | null;
    customer_id: string | null;
    follow_up_total: number;
    follow_up_completed: number;
    last_stage_move_at: Date | null;
    requirement_count: number;
    closed: boolean;
  }>(sql`
    select
      o.id,
      o.created_at,
      o.expected_value,
      o.probability_percent,
      st.probability_percent as stage_probability,
      st.sort_order as stage_sort_order,
      (select max(s2.sort_order) from lead_stages s2 where s2.tenant_id = o.tenant_id and s2.deleted_at is null) as max_stage_sort_order,
      o.expected_closing_date,
      o.assigned_to,
      o.customer_id,
      (select count(*) from lead_follow_ups f where f.opportunity_id = o.id)::int as follow_up_total,
      (select count(*) from lead_follow_ups f where f.opportunity_id = o.id and f.status = 'COMPLETED')::int as follow_up_completed,
      (select max(h.moved_at) from opportunity_stage_history h where h.opportunity_id = o.id) as last_stage_move_at,
      (select count(*) from product_requirements pr where pr.opportunity_id = o.id and pr.deleted_at is null)::int as requirement_count,
      (o.won_at is not null or o.lost_at is not null) as closed
    from opportunities o
    left join lead_stages st on st.id = o.stage_id
    where o.tenant_id = ${tenantId} and o.deleted_at is null
    ${idFilter}
  `);

  return rows.rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    expectedValue: r.expected_value,
    probabilityPercent: r.probability_percent,
    stageProbability: r.stage_probability,
    stageSortOrder: r.stage_sort_order === null ? null : Number(r.stage_sort_order),
    maxStageSortOrder: r.max_stage_sort_order === null ? null : Number(r.max_stage_sort_order),
    expectedClosingDate: r.expected_closing_date,
    assignedTo: r.assigned_to,
    customerId: r.customer_id,
    followUpTotal: Number(r.follow_up_total ?? 0),
    followUpCompleted: Number(r.follow_up_completed ?? 0),
    lastStageMoveAt: r.last_stage_move_at,
    requirementCount: Number(r.requirement_count ?? 0),
    closed: Boolean(r.closed),
  }));
}

export function buildOpportunityFeatures(row: OpportunityFeatureRow, asOf: Date | string = new Date()): FeatureVector {
  const expectedValue = row.expectedValue === null ? null : Number(row.expectedValue);
  // The deal's own probability wins; the stage's is the fallback.
  const ownProb = row.probabilityPercent === null ? null : Number(row.probabilityPercent) / 100;
  const stageProb = row.stageProbability === null ? null : Number(row.stageProbability) / 100;
  const probability = ownProb ?? stageProb;
  const stageProgress =
    row.stageSortOrder !== null && row.maxStageSortOrder ? clamp01(row.stageSortOrder / row.maxStageSortOrder) : null;
  const daysSinceCreated = daysBetween(row.createdAt, asOf);
  // Movement matters more than age: a deal that moved recently is alive.
  const daysInStage = daysBetween(row.lastStageMoveAt ?? row.createdAt, asOf);
  const asOfDate = asDate(asOf) ?? new Date();
  const daysToClosing = row.expectedClosingDate
    ? Math.floor((new Date(row.expectedClosingDate).getTime() - asOfDate.getTime()) / 86_400_000)
    : null;

  const present: Record<string, boolean> = {
    expectedValueNorm: expectedValue !== null && expectedValue > 0,
    stageProbability: probability !== null,
    stageProgressNorm: stageProgress !== null,
    followUpCountNorm: row.followUpTotal > 0,
    followUpCompletionRate: row.followUpTotal > 0,
    daysInCurrentStageNorm: daysInStage !== null,
    daysSinceCreatedNorm: daysSinceCreated !== null,
    daysToClosingNorm: daysToClosing !== null,
    requirementCountNorm: row.requirementCount > 0,
    hasOwner: Boolean(row.assignedTo),
    hasCustomer: Boolean(row.customerId),
  };

  const values = [
    saturate(expectedValue ?? 0, 500_000),
    probability ?? 0,
    stageProgress ?? 0,
    saturate(row.followUpTotal, 3),
    row.followUpTotal > 0 ? clamp01(row.followUpCompleted / row.followUpTotal) : 0,
    // Stagnation: fresh movement scores 1, decaying over ~30 days in stage.
    daysInStage === null ? 0 : 1 - saturate(daysInStage, 30),
    daysSinceCreated === null ? 0 : 1 - saturate(daysSinceCreated, 90),
    // Closing soon (and not overdue) is a positive signal; overdue scores 0.
    daysToClosing === null ? 0 : daysToClosing < 0 ? 0 : 1 - saturate(daysToClosing, 45),
    saturate(row.requirementCount, 2),
    row.assignedTo ? 1 : 0,
    row.customerId ? 1 : 0,
  ];

  return {
    names: [...OPPORTUNITY_FEATURE_NAMES],
    values,
    present,
    raw: {
      expectedValue,
      probabilityPercent: probability === null ? null : Math.round(probability * 100),
      daysInStage,
      daysSinceCreated,
      daysToClosing,
      followUpTotal: row.followUpTotal,
      followUpCompleted: row.followUpCompleted,
      requirementCount: row.requirementCount,
    },
  };
}

/** A closed opportunity described as it stood before anyone knew how it would end. */
export interface OpportunityTrainingRow {
  row: OpportunityFeatureRow;
  /** The moment of the closing move — the "present" this row's features are measured from. */
  asOf: Date;
  won: boolean;
}

/**
 * Builds the opportunity training set from pre-close snapshots.
 *
 * Reading a closed deal's *current* state to predict its outcome is circular:
 * closing sets the stage to Closed Won (100%) or Closed Lost (0%), so the
 * probability field simply restates the label and any model trained on it scores
 * a perfect AUC while having learned nothing. Instead we take the closing row
 * from `opportunity_stage_history`, which records where the deal came *from* and
 * when — the last honest description of it — and measure every count and
 * duration as of that instant.
 */
export async function loadOpportunityTrainingRows(tenantId: string): Promise<OpportunityTrainingRow[]> {
  const rows = await db.execute<{
    id: string;
    created_at: Date;
    as_of: Date;
    won: boolean;
    expected_value: string | null;
    pre_close_probability: string | null;
    pre_close_sort_order: number | null;
    max_stage_sort_order: number | null;
    expected_closing_date: string | null;
    assigned_to: string | null;
    customer_id: string | null;
    follow_up_total: number;
    follow_up_completed: number;
    entered_stage_at: Date | null;
    requirement_count: number;
  }>(sql`
    with closing as (
      -- The move that ended the deal, and the stage it was in beforehand.
      select distinct on (h.opportunity_id)
        h.opportunity_id, h.moved_at, h.from_stage_id, h.expected_value
      from opportunity_stage_history h
      join opportunities o on o.id = h.opportunity_id
      where o.tenant_id = ${tenantId}
        and h.to_stage_id = o.stage_id
        and (o.won_at is not null or o.lost_at is not null)
      order by h.opportunity_id, h.moved_at desc
    )
    select
      o.id,
      o.created_at,
      c.moved_at as as_of,
      (o.won_at is not null) as won,
      coalesce(nullif(c.expected_value, 0), o.expected_value) as expected_value,
      pre.probability_percent as pre_close_probability,
      pre.sort_order as pre_close_sort_order,
      (select max(s2.sort_order) from lead_stages s2 where s2.tenant_id = o.tenant_id and s2.deleted_at is null) as max_stage_sort_order,
      o.expected_closing_date,
      o.assigned_to,
      o.customer_id,
      (select count(*) from lead_follow_ups f
         where f.opportunity_id = o.id and f.created_at < c.moved_at)::int as follow_up_total,
      (select count(*) from lead_follow_ups f
         where f.opportunity_id = o.id and f.created_at < c.moved_at and f.status = 'COMPLETED')::int as follow_up_completed,
      -- When it entered the stage it closed out of, so "days in stage" is the
      -- time it actually sat there rather than time since the close.
      (select max(h2.moved_at) from opportunity_stage_history h2
         where h2.opportunity_id = o.id and h2.moved_at < c.moved_at) as entered_stage_at,
      (select count(*) from product_requirements pr
         where pr.opportunity_id = o.id and pr.deleted_at is null and pr.created_at < c.moved_at)::int as requirement_count
    from opportunities o
    join closing c on c.opportunity_id = o.id
    left join lead_stages pre on pre.id = c.from_stage_id
    where o.tenant_id = ${tenantId} and o.deleted_at is null
  `);

  return rows.rows.map((r) => ({
    asOf: r.as_of,
    won: r.won,
    row: {
      id: r.id,
      createdAt: r.created_at,
      expectedValue: r.expected_value,
      // Both probability slots carry the pre-close stage's figure: the deal's
      // own `probability_percent` column has already been overwritten by the close.
      probabilityPercent: r.pre_close_probability,
      stageProbability: r.pre_close_probability,
      stageSortOrder: r.pre_close_sort_order === null ? null : Number(r.pre_close_sort_order),
      maxStageSortOrder: r.max_stage_sort_order === null ? null : Number(r.max_stage_sort_order),
      expectedClosingDate: r.expected_closing_date,
      assignedTo: r.assigned_to,
      customerId: r.customer_id,
      followUpTotal: Number(r.follow_up_total ?? 0),
      followUpCompleted: Number(r.follow_up_completed ?? 0),
      lastStageMoveAt: r.entered_stage_at,
      requirementCount: Number(r.requirement_count ?? 0),
      // These rows are closed by definition — that is what makes them labelled
      // training data. The flag only gates *serving* predictions, not training.
      closed: true,
    },
  }));
}

/** Share of a vector's features that carry real data — the basis for prediction confidence. */
export function featureCoverage(vector: FeatureVector): number {
  const total = vector.names.length;
  if (total === 0) return 0;
  const present = vector.names.filter((n) => vector.present[n]).length;
  return present / total;
}
