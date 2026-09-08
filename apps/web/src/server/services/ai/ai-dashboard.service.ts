import { sql } from 'drizzle-orm';
import { db } from '../../db';
import { getTenantAiConfig } from './prediction.service';
import { loadActiveModel } from './model.service';

/**
 * Aggregates for the AI dashboard.
 *
 * Follows `lead-dashboard.service.ts` exactly: one exported orchestrator over a
 * set of independent section functions fired with `Promise.all`. Every figure
 * is read from stored predictions rather than recomputed here, so opening the
 * dashboard never triggers a scoring storm.
 */

/**
 * Only open records are scored, so every figure on this dashboard is about open
 * records — including the denominators.
 *
 * These two fragments are the single definition of "still open", reused by every
 * query below. Counting closed records in a denominator would peg coverage below
 * 100% forever and leave the "still filling in" banner permanently lit; counting
 * their leftover predictions in a numerator would resurrect deals the pipeline
 * has already settled.
 */
const OPEN_LEAD = (alias: string) => sql`
  exists (
    select 1 from leads l2
    left join lead_statuses s2 on s2.id = l2.lead_status_id
    where l2.id = ${sql.raw(alias)} and l2.deleted_at is null
      and coalesce(s2.behaviour, 'OPEN') not in ('CONVERTED', 'LOST')
  )`;

const OPEN_OPPORTUNITY = (alias: string) => sql`
  exists (
    select 1 from opportunities o2
    where o2.id = ${sql.raw(alias)} and o2.deleted_at is null
      and o2.won_at is null and o2.lost_at is null
  )`;

export interface AiDashboardKpis {
  scoredLeads: number;
  hotLeads: number;
  averageLeadScore: number;
  averageConversionProbability: number;
  scoredOpportunities: number;
  highWinProbability: number;
  atRiskOpportunities: number;
  aiExpectedRevenue: number;
}

/**
 * `hotFrom` is the WARM ceiling, not the HOT one.
 *
 * `classifyScore` treats (warm, hot] as HOT and anything above as VERY_HOT, so
 * counting `score > hot` here counted only VERY_HOT: a lead displaying "HOT" on
 * its own card was missing from the "Hot leads" KPI. Both now agree.
 */
async function getKpis(tenantId: string, hotFrom: number): Promise<AiDashboardKpis> {
  const [leadStats] = (
    await db.execute<{ scored: number; hot: number; avg_score: number; avg_prob: number }>(sql`
      select
        count(*)::int as scored,
        count(*) filter (where score > ${hotFrom})::int as hot,
        coalesce(round(avg(score)), 0)::int as avg_score,
        coalesce(round(avg(probability)), 0)::int as avg_prob
      from ai_predictions p
      where p.tenant_id = ${tenantId} and p.entity_type = 'LEAD' and p.expires_at is null
        and ${OPEN_LEAD('p.entity_id')}
    `)
  ).rows;

  const [oppStats] = (
    await db.execute<{ scored: number; high: number; at_risk: number; expected_revenue: string }>(sql`
      select
        count(*)::int as scored,
        count(*) filter (where p.probability >= 70)::int as high,
        count(*) filter (where p.risk_level in ('HIGH','CRITICAL'))::int as at_risk,
        coalesce(sum(o.expected_value * (p.probability / 100.0)), 0)::text as expected_revenue
      from ai_predictions p
      join opportunities o on o.id = p.entity_id and o.deleted_at is null
      where p.tenant_id = ${tenantId} and p.entity_type = 'OPPORTUNITY' and p.expires_at is null
        and o.won_at is null and o.lost_at is null
    `)
  ).rows;

  return {
    scoredLeads: Number(leadStats?.scored ?? 0),
    hotLeads: Number(leadStats?.hot ?? 0),
    averageLeadScore: Number(leadStats?.avg_score ?? 0),
    averageConversionProbability: Number(leadStats?.avg_prob ?? 0),
    scoredOpportunities: Number(oppStats?.scored ?? 0),
    highWinProbability: Number(oppStats?.high ?? 0),
    atRiskOpportunities: Number(oppStats?.at_risk ?? 0),
    aiExpectedRevenue: Number(oppStats?.expected_revenue ?? 0),
  };
}

/** Score histogram in ten buckets — the dashboard's distribution chart. */
async function getScoreDistribution(tenantId: string, entityType: 'LEAD' | 'OPPORTUNITY') {
  const rows = await db.execute<{ bucket: number; n: number }>(sql`
    select least(9, floor(p.score / 10.0))::int as bucket, count(*)::int as n
    from ai_predictions p
    where p.tenant_id = ${tenantId} and p.entity_type = ${entityType}
      and p.expires_at is null and p.score is not null
      and ${entityType === 'LEAD' ? OPEN_LEAD('p.entity_id') : OPEN_OPPORTUNITY('p.entity_id')}
    group by 1
    order by 1
  `);
  const counts = Array.from({ length: 10 }, (_, i) => ({ from: i * 10, to: i * 10 + 9, count: 0 }));
  for (const r of rows.rows) {
    const idx = Number(r.bucket);
    if (counts[idx]) counts[idx]!.count = Number(r.n);
  }
  return counts;
}

async function getRiskBreakdown(tenantId: string) {
  const rows = await db.execute<{ risk_level: string; n: number }>(sql`
    select p.risk_level, count(*)::int as n
    from ai_predictions p
    where p.tenant_id = ${tenantId} and p.entity_type = 'OPPORTUNITY'
      and p.expires_at is null and p.risk_level is not null
      and ${OPEN_OPPORTUNITY('p.entity_id')}
    group by 1
  `);
  const base: Record<string, number> = { UNKNOWN: 0, LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 };
  for (const r of rows.rows) base[r.risk_level] = Number(r.n);
  return base;
}

/** Pipeline value split by predicted win band — the "AI expected value" table. */
async function getPipelineByConfidence(tenantId: string) {
  const rows = await db.execute<{ band: string; deals: number; value: string; weighted: string }>(sql`
    select
      case
        when p.probability >= 70 then 'HIGH'
        when p.probability >= 40 then 'MEDIUM'
        else 'AT_RISK'
      end as band,
      count(*)::int as deals,
      coalesce(sum(o.expected_value), 0)::text as value,
      coalesce(sum(o.expected_value * (p.probability / 100.0)), 0)::text as weighted
    from ai_predictions p
    join opportunities o on o.id = p.entity_id and o.deleted_at is null
    where p.tenant_id = ${tenantId} and p.entity_type = 'OPPORTUNITY' and p.expires_at is null
      and o.won_at is null and o.lost_at is null
    group by 1
  `);
  const base = {
    HIGH: { deals: 0, value: 0, weighted: 0 },
    MEDIUM: { deals: 0, value: 0, weighted: 0 },
    AT_RISK: { deals: 0, value: 0, weighted: 0 },
  };
  for (const r of rows.rows) {
    const key = r.band as keyof typeof base;
    if (base[key]) base[key] = { deals: Number(r.deals), value: Number(r.value), weighted: Number(r.weighted) };
  }
  return base;
}

/** The deals most worth acting on: high value, low predicted win, already stale. */
async function getTopRisks(tenantId: string, limit = 8) {
  const rows = await db.execute<{
    id: string;
    name: string;
    number: string;
    expected_value: string;
    probability: string;
    risk_level: string;
    recommended_action: string;
    recommended_reason: string;
  }>(sql`
    select o.id, o.opportunity_name as name, o.opportunity_number as number,
           o.expected_value, p.probability, p.risk_level,
           p.recommended_action, p.recommended_reason
    from ai_predictions p
    join opportunities o on o.id = p.entity_id and o.deleted_at is null
    where p.tenant_id = ${tenantId} and p.entity_type = 'OPPORTUNITY' and p.expires_at is null
      and o.won_at is null and o.lost_at is null
      and p.risk_level in ('HIGH','CRITICAL')
    order by o.expected_value desc nulls last
    limit ${limit}
  `);
  return rows.rows.map((r) => ({
    id: r.id,
    name: r.name,
    number: r.number,
    expectedValue: Number(r.expected_value ?? 0),
    probability: Number(r.probability ?? 0),
    riskLevel: r.risk_level,
    recommendedAction: r.recommended_action,
    recommendedReason: r.recommended_reason,
  }));
}

async function getTopLeads(tenantId: string, limit = 8) {
  const rows = await db.execute<{
    id: string;
    name: string;
    number: string;
    score: number;
    probability: string;
    recommended_action: string;
  }>(sql`
    select l.id, l.lead_name as name, l.lead_number as number,
           p.score, p.probability, p.recommended_action
    from ai_predictions p
    join leads l on l.id = p.entity_id and l.deleted_at is null
    where p.tenant_id = ${tenantId} and p.entity_type = 'LEAD' and p.expires_at is null
      and ${OPEN_LEAD('p.entity_id')}
    order by p.score desc nulls last
    limit ${limit}
  `);
  return rows.rows.map((r) => ({
    id: r.id,
    name: r.name,
    number: r.number,
    score: Number(r.score ?? 0),
    probability: Number(r.probability ?? 0),
    recommendedAction: r.recommended_action,
  }));
}

/** How much of the CRM has actually been scored — the honest counterpart to every figure above. */
async function getCoverage(tenantId: string) {
  const [row] = (
    await db.execute<{ leads: number; scored_leads: number; opps: number; scored_opps: number }>(sql`
      select
        (select count(*) from leads l
           left join lead_statuses s on s.id = l.lead_status_id
           where l.tenant_id = ${tenantId} and l.deleted_at is null
             and coalesce(s.behaviour, 'OPEN') not in ('CONVERTED', 'LOST'))::int as leads,
        (select count(*) from ai_predictions p
           where p.tenant_id = ${tenantId} and p.entity_type = 'LEAD' and p.expires_at is null
             and ${OPEN_LEAD('p.entity_id')})::int as scored_leads,
        (select count(*) from opportunities o
           where o.tenant_id = ${tenantId} and o.deleted_at is null
             and o.won_at is null and o.lost_at is null)::int as opps,
        (select count(*) from ai_predictions p
           where p.tenant_id = ${tenantId} and p.entity_type = 'OPPORTUNITY' and p.expires_at is null
             and ${OPEN_OPPORTUNITY('p.entity_id')})::int as scored_opps
    `)
  ).rows;
  return {
    leads: Number(row?.leads ?? 0),
    scoredLeads: Number(row?.scored_leads ?? 0),
    opportunities: Number(row?.opps ?? 0),
    scoredOpportunities: Number(row?.scored_opps ?? 0),
  };
}

/**
 * A model that fails to load must not take the dashboard down with it — but it
 * must not vanish quietly either, or "why is this on the rules engine?" becomes
 * unanswerable. Degrade to the rules engine, and say so in the log.
 */
function onModelLoadFailure(modelType: string) {
  return (err: unknown) => {
    console.error(`[ai] failed to load active  model; falling back to the rules engine:`, err);
    return null;
  };
}

/** Which layer is answering, and why — surfaced so nobody mistakes rules output for a trained model. */
async function getModelStatus(tenantId: string) {
  const [leadModel, oppModel] = await Promise.all([
    loadActiveModel(tenantId, 'LEAD_CONVERSION').catch(onModelLoadFailure('LEAD_CONVERSION')),
    loadActiveModel(tenantId, 'OPPORTUNITY_WIN').catch(onModelLoadFailure('OPPORTUNITY_WIN')),
  ]);

  const runs = await db.execute<{ model_type: string; gate_result: string; message: string; started_at: Date }>(sql`
    select distinct on (model_type) model_type, gate_result, message, started_at
    from ai_training_runs
    where tenant_id = ${tenantId}
    order by model_type, started_at desc
  `);
  const lastRunByType = new Map(runs.rows.map((r) => [r.model_type, r]));

  const describe = (type: 'LEAD_CONVERSION' | 'OPPORTUNITY_WIN', model: { version: number } | null) => {
    const run = lastRunByType.get(type);
    return {
      modelType: type,
      active: Boolean(model),
      version: model?.version ?? null,
      lastRunAt: run?.started_at ?? null,
      lastRunResult: run?.gate_result ?? null,
      message: run?.message ?? 'Not trained yet — scores come from the rules engine.',
    };
  };

  return [describe('LEAD_CONVERSION', leadModel), describe('OPPORTUNITY_WIN', oppModel)];
}

export async function getAiDashboard(tenantId: string) {
  const config = await getTenantAiConfig(tenantId);

  const [kpis, leadScoreDistribution, oppScoreDistribution, riskBreakdown, pipelineByConfidence, topRisks, topLeads, coverage, models] =
    await Promise.all([
      getKpis(tenantId, config.scoreBands.warm),
      getScoreDistribution(tenantId, 'LEAD'),
      getScoreDistribution(tenantId, 'OPPORTUNITY'),
      getRiskBreakdown(tenantId),
      getPipelineByConfidence(tenantId),
      getTopRisks(tenantId),
      getTopLeads(tenantId),
      getCoverage(tenantId),
      getModelStatus(tenantId),
    ]);

  return {
    kpis,
    leadScoreDistribution,
    oppScoreDistribution,
    riskBreakdown,
    pipelineByConfidence,
    topRisks,
    topLeads,
    coverage,
    models,
    scoreBands: config.scoreBands,
  };
}
