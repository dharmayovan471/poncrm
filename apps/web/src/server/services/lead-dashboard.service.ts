import { and, asc, count, desc, eq, gte, isNotNull, isNull, lt, lte, sql, type SQL } from 'drizzle-orm';
import { customerDivisions, customers, db, leadFollowUps, leads, leadSources, leadStages, leadStatuses, leadTemperatures, users } from '../db';
import { buildLeadFilterConditions } from './lead.service';
import type { LeadListQuery } from '@pon/shared';

export type TrendGranularity = 'daily' | 'weekly' | 'monthly';

function notDeleted() {
  return isNull(leads.deletedAt);
}

/** A lead whose status row carries this behaviour, whatever it is named. */
const byBehaviour = (behaviour: string) =>
  sql`exists (select 1 from lead_statuses s where s.id = ${leads.leadStatusId} and s.behaviour = ${behaviour})`;

/** A lead whose status row has this code — for the two open statuses shown separately. */
const byStatusCode = (code: string) =>
  sql`exists (select 1 from lead_statuses s where s.id = ${leads.leadStatusId} and s.code = ${code})`;

const byTemperatureCode = (code: string) =>
  sql`exists (select 1 from lead_temperatures t where t.id = ${leads.leadTemperatureId} and t.code = ${code})`;

export async function getLeadDashboardSummary(tenantId: string) {
  const base = and(eq(leads.tenantId, tenantId), notDeleted());
  const today = new Date().toISOString().slice(0, 10);

  const [
    [totalRow],
    [newRow],
    [contactedRow],
    [qualifiedRow],
    [convertedRow],
    [lostRow],
    [hotRow],
    [warmRow],
    [coldRow],
    [newCustomerRow],
    [exCustomerRow],
    [repeatLeadRow],
    [followUpsTodayRow],
    [overdueRow],
    [pipelineRow],
  ] = await Promise.all([
    db.select({ value: count() }).from(leads).where(base),
    // "New" and "Contacted" are open statuses a tenant may rename or replace,
    // so they are counted by code; everything else counts by behaviour, which
    // survives any renaming.
    db.select({ value: count() }).from(leads).where(and(base, byStatusCode('NEW'))),
    db.select({ value: count() }).from(leads).where(and(base, byStatusCode('CONTACTED'))),
    db.select({ value: count() }).from(leads).where(and(base, byBehaviour('QUALIFIED'))),
    db.select({ value: count() }).from(leads).where(and(base, byBehaviour('CONVERTED'))),
    db.select({ value: count() }).from(leads).where(and(base, byBehaviour('LOST'))),
    db.select({ value: count() }).from(leads).where(and(base, byTemperatureCode('HOT'))),
    db.select({ value: count() }).from(leads).where(and(base, byTemperatureCode('WARM'))),
    db.select({ value: count() }).from(leads).where(and(base, byTemperatureCode('COLD'))),
    db.select({ value: count() }).from(leads).where(and(base, eq(leads.customerCategory, 'NEW_CUSTOMER'))),
    db.select({ value: count() }).from(leads).where(and(base, eq(leads.customerCategory, 'EX_CUSTOMER'))),
    db.select({ value: count() }).from(leads).where(and(base, eq(leads.customerCategory, 'REPEAT_LEAD'))),
    db
      .select({ value: count() })
      .from(leadFollowUps)
      .where(and(eq(leadFollowUps.tenantId, tenantId), eq(leadFollowUps.status, 'PENDING'), eq(leadFollowUps.followUpDate, today))),
    db
      .select({ value: count() })
      .from(leadFollowUps)
      .where(and(eq(leadFollowUps.tenantId, tenantId), eq(leadFollowUps.status, 'PENDING'), lt(leadFollowUps.followUpDate, today))),
    db
      .select({ value: sql<string>`coalesce(sum(${leads.expectedValue}), 0)` })
      .from(leads)
      .where(
        and(
          base,
          sql`not exists (
            select 1 from lead_statuses s
            where s.id = ${leads.leadStatusId} and s.behaviour in ('LOST', 'CONVERTED')
          )`,
        ),
      ),
  ]);

  return {
    total: totalRow?.value ?? 0,
    new: newRow?.value ?? 0,
    contacted: contactedRow?.value ?? 0,
    qualified: qualifiedRow?.value ?? 0,
    converted: convertedRow?.value ?? 0,
    lost: lostRow?.value ?? 0,
    hot: hotRow?.value ?? 0,
    warm: warmRow?.value ?? 0,
    cold: coldRow?.value ?? 0,
    newCustomer: newCustomerRow?.value ?? 0,
    exCustomer: exCustomerRow?.value ?? 0,
    repeatLead: repeatLeadRow?.value ?? 0,
    followUpsToday: followUpsTodayRow?.value ?? 0,
    overdue: overdueRow?.value ?? 0,
    pipelineValue: Number(pipelineRow?.value ?? 0),
  };
}

/** Top leads by estimated deal value - real, sorted data, no fabricated thresholds. */
export async function getTopHighValueLeads(tenantId: string, limit = 5) {
  // Joined so the dashboard can render the tenant's own status label and
  // colour without a second request per row.
  const rows = await db
    .select({
      lead: leads,
      statusName: leadStatuses.name,
      statusColour: leadStatuses.colour,
      statusBehaviour: leadStatuses.behaviour,
    })
    .from(leads)
    .leftJoin(leadStatuses, eq(leadStatuses.id, leads.leadStatusId))
    .where(and(eq(leads.tenantId, tenantId), notDeleted(), isNotNull(leads.expectedValue)))
    .orderBy(desc(leads.expectedValue))
    .limit(limit);

  return rows.map(({ lead, ...master }) => ({ ...lead, ...master }));
}

/** Granularity-aware creation trend — daily (30d) / weekly (12wk) / monthly (6mo), each bucketed and labelled to suit its own window. */
export async function getLeadTrend(tenantId: string, granularity: TrendGranularity = 'monthly') {
  const base = and(eq(leads.tenantId, tenantId), notDeleted());

  if (granularity === 'daily') {
    const rows = await db
      .select({ label: sql<string>`to_char(${leads.createdAt}, 'YYYY-MM-DD')`, value: count() })
      .from(leads)
      .where(and(base, gte(leads.createdAt, sql`now() - interval '30 days'`)))
      .groupBy(sql`to_char(${leads.createdAt}, 'YYYY-MM-DD')`)
      .orderBy(sql`to_char(${leads.createdAt}, 'YYYY-MM-DD')`);
    return rows.map((r) => ({ label: r.label, count: r.value }));
  }

  if (granularity === 'weekly') {
    const rows = await db
      .select({ label: sql<string>`to_char(date_trunc('week', ${leads.createdAt}), 'YYYY-MM-DD')`, value: count() })
      .from(leads)
      .where(and(base, gte(leads.createdAt, sql`now() - interval '12 weeks'`)))
      .groupBy(sql`date_trunc('week', ${leads.createdAt})`)
      .orderBy(sql`date_trunc('week', ${leads.createdAt})`);
    return rows.map((r) => ({ label: r.label, count: r.value }));
  }

  const rows = await db
    .select({ label: sql<string>`to_char(${leads.createdAt}, 'YYYY-MM')`, value: count() })
    .from(leads)
    .where(and(base, gte(leads.createdAt, sql`now() - interval '6 months'`)))
    .groupBy(sql`to_char(${leads.createdAt}, 'YYYY-MM')`)
    .orderBy(sql`to_char(${leads.createdAt}, 'YYYY-MM')`);
  return rows.map((r) => ({ label: r.label, count: r.value }));
}

export async function getLeadSourceAnalysis(tenantId: string) {
  const rows = await db
    .select({ source: sql<string>`coalesce(src.name, 'Unspecified')`, value: count() })
    .from(leads)
    .leftJoin(sql`lead_sources src`, sql`src.id = ${leads.leadSourceId}`)
    .where(and(eq(leads.tenantId, tenantId), notDeleted()))
    .groupBy(sql`coalesce(src.name, 'Unspecified')`)
    .orderBy(sql`count(*) desc`);

  return rows.map((r) => ({ source: r.source, count: r.value }));
}

export async function getLeadStatusAnalysis(tenantId: string) {
  const rows = await db
    .select({ status: sql<string>`coalesce(${leadStatuses.name}, 'Unspecified')`, colour: leadStatuses.colour, value: count() })
    .from(leads)
    .leftJoin(leadStatuses, eq(leadStatuses.id, leads.leadStatusId))
    .where(and(eq(leads.tenantId, tenantId), notDeleted()))
    .groupBy(leadStatuses.name, leadStatuses.colour)
    .orderBy(sql`count(*) desc`);

  return rows.map((r) => ({ status: r.status, colour: r.colour, count: r.value }));
}

export async function getLeadTemperatureAnalysis(tenantId: string) {
  const rows = await db
    .select({ temperature: sql<string>`coalesce(${leadTemperatures.name}, 'Unspecified')`, colour: leadTemperatures.colour, value: count() })
    .from(leads)
    .leftJoin(leadTemperatures, eq(leadTemperatures.id, leads.leadTemperatureId))
    .where(and(eq(leads.tenantId, tenantId), notDeleted()))
    .groupBy(leadTemperatures.name, leadTemperatures.colour)
    .orderBy(sql`count(*) desc`);

  return rows.map((r) => ({ temperature: r.temperature, colour: r.colour, count: r.value }));
}

/** Per-owner rollup for the dashboard's Owner Performance table — unassigned leads are grouped under 'Unassigned'. */
export async function getLeadOwnerPerformance(tenantId: string) {
  const rows = await db
    .select({
      ownerId: leads.assignedTo,
      firstName: users.firstName,
      lastName: users.lastName,
      total: count(),
      qualified: sql<number>`count(*) filter (where ${byBehaviour('QUALIFIED')})`,
      converted: sql<number>`count(*) filter (where ${byBehaviour('CONVERTED')})`,
    })
    .from(leads)
    .leftJoin(users, eq(users.id, leads.assignedTo))
    .where(and(eq(leads.tenantId, tenantId), notDeleted()))
    .groupBy(leads.assignedTo, users.firstName, users.lastName)
    .orderBy(sql`count(*) desc`);

  return rows.map((r) => {
    const converted = Number(r.converted);
    return {
      ownerId: r.ownerId,
      ownerName: r.ownerId ? [r.firstName, r.lastName].filter(Boolean).join(' ') || 'Unknown user' : 'Unassigned',
      total: r.total,
      qualified: Number(r.qualified),
      converted,
      conversionRate: r.total > 0 ? Math.round((converted / r.total) * 1000) / 10 : 0,
    };
  });
}

/* ==================================================================== */
/* FILTERED OVERVIEW — powers the redesigned /dashboard screen.         */
/*                                                                      */
/* Every section below is scoped by the same `LeadDashboardFilters`,    */
/* built with the exact `buildLeadFilterConditions` Lead List itself    */
/* uses, so the dashboard can never disagree with Lead List about what  */
/* a filter means. The six functions above stay untouched — Lead List's */
/* own mini KPI strip still calls `getLeadDashboardSummary` directly.   */
/* ==================================================================== */

export type LeadDashboardFilters = Pick<
  LeadListQuery,
  | 'leadStatusId'
  | 'leadTemperatureId'
  | 'leadSourceId'
  | 'salesTeamId'
  | 'industryId'
  | 'customerId'
  | 'divisionId'
  | 'assignedTo'
  | 'dateFrom'
  | 'dateTo'
  | 'dateBasis'
  | 'search'
  | 'companyName'
  | 'customerTypeIds'
  | 'customerStatus'
  | 'divisionIds'
  | 'contactPersonIds'
  | 'assignedToIds'
  | 'productId'
  | 'productTypeIds'
  | 'requirementStatus'
  | 'followUpStatus'
  | 'followUpType'
  | 'followUpAssignedTo'
  | 'nextFollowUpDate'
  | 'overdueFollowUpsOnly'
>;

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/** The previous window of equal length, immediately before this one — for growth %. Mirrors `md-dashboard.service.ts`'s helper of the same name (no shared dashboard-util module exists to extend instead). */
function priorPeriod(dateFrom?: string, dateTo?: string): { from?: string; to?: string } {
  if (!dateFrom || !dateTo) return {};
  const from = new Date(dateFrom);
  const to = new Date(dateTo);
  const spanMs = to.getTime() - from.getTime();
  const priorTo = new Date(from.getTime() - 86_400_000);
  const priorFrom = new Date(priorTo.getTime() - spanMs);
  return { from: priorFrom.toISOString().slice(0, 10), to: priorTo.toISOString().slice(0, 10) };
}

function growthPercent(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null; // undefined growth off a zero base, not "infinite"
  return round2(((current - previous) / previous) * 100);
}

async function countLeads(where: SQL | undefined, extra?: SQL) {
  const [row] = await db.select({ value: count() }).from(leads).where(extra ? and(where, extra) : where);
  return row?.value ?? 0;
}

async function sumLeadValue(column: typeof leads.expectedValue | typeof leads.convertedValue, where: SQL | undefined, extra?: SQL) {
  const [row] = await db.select({ value: sql<string>`coalesce(sum(${column}), 0)` }).from(leads).where(extra ? and(where, extra) : where);
  return num(row?.value);
}

/** Raw KPI counts for one window — called twice (current + prior period) to derive growth %. */
async function getRawKpis(tenantId: string, filters: LeadDashboardFilters) {
  const where = buildLeadFilterConditions(tenantId, filters);
  const [total, newCount, qualified, hot, won, lost, pipelineValue, wonValue, newCustomer, exCustomer, repeatLead] = await Promise.all([
    countLeads(where),
    countLeads(where, byStatusCode('NEW')),
    countLeads(where, byBehaviour('QUALIFIED')),
    countLeads(where, byTemperatureCode('HOT')),
    countLeads(where, byBehaviour('CONVERTED')),
    countLeads(where, byBehaviour('LOST')),
    sumLeadValue(leads.expectedValue, where, sql`not exists (select 1 from lead_statuses s where s.id = ${leads.leadStatusId} and s.behaviour in ('LOST', 'CONVERTED'))`),
    sumLeadValue(leads.convertedValue, where, byBehaviour('CONVERTED')),
    countLeads(where, eq(leads.customerCategory, 'NEW_CUSTOMER')),
    countLeads(where, eq(leads.customerCategory, 'EX_CUSTOMER')),
    countLeads(where, eq(leads.customerCategory, 'REPEAT_LEAD')),
  ]);
  return { total, new: newCount, qualified, hot, won, lost, pipelineValue, wonValue, newCustomer, exCustomer, repeatLead };
}

interface KpiWithDelta {
  value: number;
  growthPercent: number | null;
}
function withDelta(current: number, previous: number | null): KpiWithDelta {
  return { value: current, growthPercent: previous === null ? null : growthPercent(current, previous) };
}

/** KPI strip: each countable KPI paired with its period-over-period change (null when no date range is selected — nothing to compare against). */
async function getKpis(tenantId: string, filters: LeadDashboardFilters) {
  const prior = priorPeriod(filters.dateFrom, filters.dateTo);
  const hasPrior = Boolean(prior.from && prior.to);

  const [current, previous, followUpsDueToday] = await Promise.all([
    getRawKpis(tenantId, filters),
    hasPrior ? getRawKpis(tenantId, { ...filters, dateFrom: prior.from, dateTo: prior.to }) : null,
    getFollowUpDueTodayCount(tenantId, filters),
  ]);

  return {
    total: withDelta(current.total, previous?.total ?? null),
    new: withDelta(current.new, previous?.new ?? null),
    qualified: withDelta(current.qualified, previous?.qualified ?? null),
    hot: withDelta(current.hot, previous?.hot ?? null),
    won: withDelta(current.won, previous?.won ?? null),
    lost: withDelta(current.lost, previous?.lost ?? null),
    pipelineValue: withDelta(round2(current.pipelineValue), previous ? round2(previous.pipelineValue) : null),
    wonValue: round2(current.wonValue),
    followUpsDue: followUpsDueToday,
    // The shared new/ex/repeat classification — plain counts, not
    // period-over-period deltas like the KPIs above, matching the simple
    // count-card mockup rather than the KPI-strip treatment.
    newCustomer: current.newCustomer,
    exCustomer: current.exCustomer,
    repeatLead: current.repeatLead,
  };
}

/* ---------------------------- Pipeline funnel ---------------------------- */
/** Every active stage appears, in `sortOrder`, even with zero leads — mirrors the `stageFunnel` CRM report's own "no gaps hidden" rule. */
async function getPipelineFunnel(tenantId: string, filters: LeadDashboardFilters) {
  const where = buildLeadFilterConditions(tenantId, filters);
  const [stages, deals] = await Promise.all([
    db
      .select({ id: leadStages.id, name: leadStages.name, colour: leadStages.colour, sortOrder: leadStages.sortOrder })
      .from(leadStages)
      .where(and(eq(leadStages.tenantId, tenantId), isNull(leadStages.deletedAt), eq(leadStages.isActive, true)))
      .orderBy(asc(leadStages.sortOrder)),
    db.select({ stageId: leads.leadStageId, expectedValue: leads.expectedValue }).from(leads).where(where),
  ]);

  const firstStageCount = deals.filter((d) => d.stageId === stages[0]?.id).length || deals.length;
  return stages.map((stage) => {
    const inStage = deals.filter((d) => d.stageId === stage.id);
    const value = round2(inStage.reduce((sum, d) => sum + num(d.expectedValue), 0));
    return {
      // Carried so a click can drill down by id rather than re-matching on
      // the name — a stage can be renamed, or two stages can share a name.
      stageId: stage.id,
      stageName: stage.name,
      colour: stage.colour,
      count: inStage.length,
      value,
      percent: firstStageCount > 0 ? Math.round((inStage.length / firstStageCount) * 100) : 0,
    };
  });
}

/* ------------------------------- Trend ------------------------------- */
/** Created vs Qualified vs Converted, bucketed by creation date at the chosen granularity — three parallel `filter (where ...)` counts in one grouped query. */
async function getFilteredTrend(tenantId: string, filters: LeadDashboardFilters, granularity: TrendGranularity) {
  const where = buildLeadFilterConditions(tenantId, filters);
  const bucketExpr =
    granularity === 'daily'
      ? sql<string>`to_char(${leads.createdAt}, 'YYYY-MM-DD')`
      : granularity === 'weekly'
        ? sql<string>`to_char(date_trunc('week', ${leads.createdAt}), 'YYYY-MM-DD')`
        : sql<string>`to_char(${leads.createdAt}, 'YYYY-MM')`;
  const windowClause =
    granularity === 'daily'
      ? gte(leads.createdAt, sql`now() - interval '30 days'`)
      : granularity === 'weekly'
        ? gte(leads.createdAt, sql`now() - interval '12 weeks'`)
        : gte(leads.createdAt, sql`now() - interval '6 months'`);

  const rows = await db
    .select({
      label: bucketExpr,
      created: count(),
      qualified: sql<number>`count(*) filter (where ${byBehaviour('QUALIFIED')})`,
      won: sql<number>`count(*) filter (where ${byBehaviour('CONVERTED')})`,
    })
    .from(leads)
    .where(and(where, windowClause))
    .groupBy(bucketExpr)
    .orderBy(bucketExpr);

  return rows.map((r) => ({ label: r.label, created: r.created, qualified: Number(r.qualified), won: Number(r.won) }));
}

/* --------------------------- Source performance --------------------------- */
async function getFilteredSourcePerformance(tenantId: string, filters: LeadDashboardFilters) {
  const where = buildLeadFilterConditions(tenantId, filters);
  const rows = await db
    .select({
      // Carried so a click can drill down by id — null for "Unspecified",
      // which is exactly what "no source set" means as a filter too.
      sourceId: leadSources.id,
      source: sql<string>`coalesce(${leadSources.name}, 'Unspecified')`,
      count: count(),
      converted: sql<number>`count(*) filter (where ${byBehaviour('CONVERTED')})`,
      lost: sql<number>`count(*) filter (where ${byBehaviour('LOST')})`,
      value: sql<string>`coalesce(sum(${leads.expectedValue}), 0)`,
    })
    .from(leads)
    .leftJoin(leadSources, eq(leadSources.id, leads.leadSourceId))
    .where(where)
    .groupBy(leadSources.id, leadSources.name)
    .orderBy(sql`count(*) desc`);

  const total = rows.reduce((sum, r) => sum + r.count, 0);
  return rows.map((r) => {
    const converted = Number(r.converted);
    const lost = Number(r.lost);
    const decided = converted + lost;
    return {
      sourceId: r.sourceId,
      source: r.source,
      count: r.count,
      percent: total > 0 ? Math.round((r.count / total) * 100) : 0,
      conversionRate: decided > 0 ? Math.round((converted / decided) * 1000) / 10 : 0,
      value: round2(num(r.value)),
    };
  });
}

/* --------------------------- Status distribution --------------------------- */
async function getFilteredStatusDistribution(tenantId: string, filters: LeadDashboardFilters) {
  const where = buildLeadFilterConditions(tenantId, filters);
  const rows = await db
    .select({
      // Carried so a click can drill down by id — null for the "Unspecified"
      // bucket, which is exactly what "no status set" means as a filter too.
      statusId: leadStatuses.id,
      status: sql<string>`coalesce(${leadStatuses.name}, 'Unspecified')`,
      colour: leadStatuses.colour,
      count: count(),
    })
    .from(leads)
    .leftJoin(leadStatuses, eq(leadStatuses.id, leads.leadStatusId))
    .where(where)
    .groupBy(leadStatuses.id, leadStatuses.name, leadStatuses.colour)
    .orderBy(sql`count(*) desc`);

  const total = rows.reduce((sum, r) => sum + r.count, 0);
  return rows.map((r) => ({
    statusId: r.statusId,
    status: r.status,
    colour: r.colour,
    count: r.count,
    percent: total > 0 ? Math.round((r.count / total) * 100) : 0,
  }));
}

/* ----------------------------- Temperature ----------------------------- */
async function getFilteredTemperature(tenantId: string, filters: LeadDashboardFilters) {
  const where = buildLeadFilterConditions(tenantId, filters);
  const rows = await db
    .select({
      temperature: sql<string>`coalesce(${leadTemperatures.name}, 'Unspecified')`,
      code: leadTemperatures.code,
      colour: leadTemperatures.colour,
      count: count(),
      value: sql<string>`coalesce(sum(${leads.expectedValue}), 0)`,
    })
    .from(leads)
    .leftJoin(leadTemperatures, eq(leadTemperatures.id, leads.leadTemperatureId))
    .where(where)
    .groupBy(leadTemperatures.name, leadTemperatures.code, leadTemperatures.colour)
    .orderBy(sql`count(*) desc`);

  return rows.map((r) => ({ temperature: r.temperature, code: r.code, colour: r.colour, count: r.count, value: round2(num(r.value)) }));
}

/* --------------------------- Follow-up activity --------------------------- */
/**
 * Due Today / Overdue / Upcoming are inherently relative to *now*, not the
 * selected date range — the global date filter does not apply to them (only
 * the other filters do, via the join to `leads`). Completed does respect the
 * date range, since "how many did we complete this quarter" is a real,
 * period-scoped question.
 */
function leadJoinCondition(tenantId: string, filters: LeadDashboardFilters) {
  const { dateFrom: _dateFrom, dateTo: _dateTo, ...rest } = filters;
  return buildLeadFilterConditions(tenantId, rest);
}

async function getFollowUpDueTodayCount(tenantId: string, filters: LeadDashboardFilters) {
  const today = new Date().toISOString().slice(0, 10);
  const [row] = await db
    .select({ value: count() })
    .from(leadFollowUps)
    .innerJoin(leads, eq(leads.id, leadFollowUps.leadId))
    .where(and(leadJoinCondition(tenantId, filters), eq(leadFollowUps.status, 'PENDING'), eq(leadFollowUps.followUpDate, today)));
  return row?.value ?? 0;
}

async function getFollowUpActivity(tenantId: string, filters: LeadDashboardFilters) {
  const today = new Date().toISOString().slice(0, 10);
  const leadWhere = leadJoinCondition(tenantId, filters);
  const withFilters = buildLeadFilterConditions(tenantId, filters);

  const [dueToday, overdue, upcoming, completed] = await Promise.all([
    getFollowUpDueTodayCount(tenantId, filters),
    db
      .select({ value: count() })
      .from(leadFollowUps)
      .innerJoin(leads, eq(leads.id, leadFollowUps.leadId))
      .where(and(leadWhere, eq(leadFollowUps.status, 'PENDING'), lt(leadFollowUps.followUpDate, today)))
      .then((r) => r[0]?.value ?? 0),
    db
      .select({ value: count() })
      .from(leadFollowUps)
      .innerJoin(leads, eq(leads.id, leadFollowUps.leadId))
      .where(and(leadWhere, eq(leadFollowUps.status, 'PENDING'), sql`${leadFollowUps.followUpDate} > ${today}`))
      .then((r) => r[0]?.value ?? 0),
    // Completed respects the full filter set, date range included.
    db
      .select({ value: count() })
      .from(leadFollowUps)
      .innerJoin(leads, eq(leads.id, leadFollowUps.leadId))
      .where(and(withFilters, eq(leadFollowUps.status, 'COMPLETED')))
      .then((r) => r[0]?.value ?? 0),
  ]);

  return { dueToday, overdue, upcoming, completed };
}

/** Last 7 days: follow-ups scheduled for that day vs. completed that day — for the small trend chart under Follow-up Activity. */
async function getFollowUpTrend(tenantId: string, filters: LeadDashboardFilters) {
  const leadWhere = leadJoinCondition(tenantId, filters);
  const rows = await db
    .select({
      label: sql<string>`to_char(${leadFollowUps.followUpDate}, 'YYYY-MM-DD')`,
      scheduled: count(),
      completed: sql<number>`count(*) filter (where ${leadFollowUps.status} = 'COMPLETED')`,
    })
    .from(leadFollowUps)
    .innerJoin(leads, eq(leads.id, leadFollowUps.leadId))
    .where(and(leadWhere, gte(leadFollowUps.followUpDate, sql`current_date - interval '6 days'`), lte(leadFollowUps.followUpDate, sql`current_date`)))
    .groupBy(leadFollowUps.followUpDate)
    .orderBy(leadFollowUps.followUpDate);

  return rows.map((r) => ({ label: r.label, scheduled: r.scheduled, completed: Number(r.completed) }));
}

/* ------------------------ Sales person performance ------------------------ */
async function getSalesPersonPerformance(tenantId: string, filters: LeadDashboardFilters) {
  const where = buildLeadFilterConditions(tenantId, filters);
  const rows = await db
    .select({
      ownerId: leads.assignedTo,
      firstName: users.firstName,
      lastName: users.lastName,
      total: count(),
      qualified: sql<number>`count(*) filter (where ${byBehaviour('QUALIFIED')})`,
      won: sql<number>`count(*) filter (where ${byBehaviour('CONVERTED')})`,
      wonValue: sql<string>`coalesce(sum(${leads.convertedValue}) filter (where ${byBehaviour('CONVERTED')}), 0)`,
    })
    .from(leads)
    .leftJoin(users, eq(users.id, leads.assignedTo))
    .where(and(where, isNotNull(leads.assignedTo)))
    .groupBy(leads.assignedTo, users.firstName, users.lastName)
    .orderBy(sql`coalesce(sum(${leads.convertedValue}) filter (where ${byBehaviour('CONVERTED')}), 0) desc`);

  return rows.map((r, i) => {
    const won = Number(r.won);
    return {
      rank: i + 1,
      ownerId: r.ownerId,
      ownerName: [r.firstName, r.lastName].filter(Boolean).join(' ') || 'Unknown user',
      total: r.total,
      qualified: Number(r.qualified),
      won,
      conversionRate: r.total > 0 ? Math.round((won / r.total) * 1000) / 10 : 0,
      wonValue: round2(num(r.wonValue)),
    };
  });
}

/* ------------------------------ Recent leads ------------------------------ */
/** Names resolved server-side (customer/division/owner) rather than reusing `listLeads` verbatim — that function is Lead List's own paginated query and does not join those names, and its contract stays untouched. */
async function getRecentLeads(tenantId: string, filters: LeadDashboardFilters, limit = 8) {
  const where = buildLeadFilterConditions(tenantId, filters);
  const rows = await db
    .select({
      id: leads.id,
      leadNumber: leads.leadNumber,
      leadName: leads.leadName,
      companyName: leads.companyName,
      customerId: leads.customerId,
      customerName: customers.customerName,
      divisionId: leads.divisionId,
      divisionName: customerDivisions.divisionName,
      sourceName: leadSources.name,
      ownerName: sql<string | null>`coalesce(${users.firstName} || ' ' || ${users.lastName}, null)`,
      statusName: leadStatuses.name,
      statusColour: leadStatuses.colour,
      temperatureName: leadTemperatures.name,
      temperatureColour: leadTemperatures.colour,
      expectedValue: leads.expectedValue,
      nextFollowUpDate: sql<string | null>`(
        select lfu.follow_up_date from lead_follow_ups lfu
        where lfu.lead_id = "leads"."id" and lfu.status = 'PENDING'
        order by lfu.follow_up_date asc limit 1
      )`,
      createdAt: leads.createdAt,
    })
    .from(leads)
    .leftJoin(customers, eq(customers.id, leads.customerId))
    .leftJoin(customerDivisions, eq(customerDivisions.id, leads.divisionId))
    .leftJoin(leadSources, eq(leadSources.id, leads.leadSourceId))
    .leftJoin(leadStatuses, eq(leadStatuses.id, leads.leadStatusId))
    .leftJoin(leadTemperatures, eq(leadTemperatures.id, leads.leadTemperatureId))
    .leftJoin(users, eq(users.id, leads.assignedTo))
    .where(where)
    .orderBy(desc(leads.createdAt))
    .limit(limit);

  return rows;
}

/* ---------------------------- Today's follow-ups ---------------------------- */
async function getTodaysFollowUps(tenantId: string, filters: LeadDashboardFilters) {
  const today = new Date().toISOString().slice(0, 10);
  const leadWhere = leadJoinCondition(tenantId, filters);
  const rows = await db
    .select({
      id: leadFollowUps.id,
      leadId: leadFollowUps.leadId,
      followUpTime: leadFollowUps.followUpTime,
      followUpType: leadFollowUps.followUpType,
      status: leadFollowUps.status,
      leadName: leads.leadName,
      customerName: customers.customerName,
      divisionName: customerDivisions.divisionName,
      ownerName: sql<string | null>`coalesce(${users.firstName} || ' ' || ${users.lastName}, null)`,
    })
    .from(leadFollowUps)
    .innerJoin(leads, eq(leads.id, leadFollowUps.leadId))
    .leftJoin(customers, eq(customers.id, leads.customerId))
    .leftJoin(customerDivisions, eq(customerDivisions.id, leads.divisionId))
    .leftJoin(users, eq(users.id, leadFollowUps.assignedTo))
    .where(and(leadWhere, eq(leadFollowUps.followUpDate, today), eq(leadFollowUps.status, 'PENDING')))
    .orderBy(asc(leadFollowUps.followUpTime));

  const now = new Date().toTimeString().slice(0, 5);
  return rows.map((r) => ({ ...r, isOverdue: Boolean(r.followUpTime && r.followUpTime < now) }));
}

/* ---------------------------- Pipeline value breakdown ---------------------------- */
async function getPipelineValueBreakdown(tenantId: string, filters: LeadDashboardFilters) {
  const where = buildLeadFilterConditions(tenantId, filters);
  const openCondition = sql`not exists (select 1 from lead_statuses s where s.id = ${leads.leadStatusId} and s.behaviour in ('LOST', 'CONVERTED'))`;

  const [active, qualified, expected, won, lost] = await Promise.all([
    sumLeadValue(leads.expectedValue, where, openCondition),
    sumLeadValue(leads.expectedValue, where, and(openCondition, byBehaviour('QUALIFIED'))!),
    // Weighted by stage probability — the same concept as an Opportunity's own "weighted value".
    db
      .select({ value: sql<string>`coalesce(sum(${leads.expectedValue} * coalesce(${leadStages.probabilityPercent}, 0) / 100), 0)` })
      .from(leads)
      .leftJoin(leadStages, eq(leadStages.id, leads.leadStageId))
      .where(and(where, openCondition))
      .then((r) => num(r[0]?.value)),
    sumLeadValue(leads.convertedValue, where, byBehaviour('CONVERTED')),
    sumLeadValue(leads.expectedValue, where, byBehaviour('LOST')),
  ]);

  return {
    active: round2(active),
    qualified: round2(qualified),
    expected: round2(expected),
    won: round2(won),
    lost: round2(lost),
  };
}

/* ------------------------------ Division analytics ------------------------------ */
async function getDivisionAnalytics(tenantId: string, filters: LeadDashboardFilters) {
  const where = buildLeadFilterConditions(tenantId, filters);
  const rows = await db
    .select({
      customerId: leads.customerId,
      customerName: customers.customerName,
      divisionId: leads.divisionId,
      divisionName: customerDivisions.divisionName,
      leadCount: count(),
      qualified: sql<number>`count(*) filter (where ${byBehaviour('QUALIFIED')})`,
      won: sql<number>`count(*) filter (where ${byBehaviour('CONVERTED')})`,
      pipelineValue: sql<string>`coalesce(sum(${leads.expectedValue}), 0)`,
    })
    .from(leads)
    .innerJoin(customers, eq(customers.id, leads.customerId))
    .innerJoin(customerDivisions, eq(customerDivisions.id, leads.divisionId))
    .where(and(where, isNotNull(leads.divisionId)))
    .groupBy(leads.customerId, customers.customerName, leads.divisionId, customerDivisions.divisionName)
    .orderBy(sql`coalesce(sum(${leads.expectedValue}), 0) desc`);

  return rows.map((r) => ({
    customerId: r.customerId,
    customerName: r.customerName,
    divisionId: r.divisionId,
    divisionName: r.divisionName,
    leadCount: r.leadCount,
    qualified: Number(r.qualified),
    won: Number(r.won),
    pipelineValue: round2(num(r.pipelineValue)),
  }));
}

/* --------------------------------- Insights --------------------------------- */
/** Open leads whose value is above the tenant's own average open-deal size and which have no PENDING follow-up scheduled at all — a real, explainable "high value, no follow-up" count, not an arbitrary threshold. */
async function getHighValueNoFollowUpCount(tenantId: string, filters: LeadDashboardFilters) {
  const where = buildLeadFilterConditions(tenantId, filters);
  const openCondition = sql`not exists (select 1 from lead_statuses s where s.id = ${leads.leadStatusId} and s.behaviour in ('LOST', 'CONVERTED'))`;
  const [avgRow] = await db
    .select({ avg: sql<string>`coalesce(avg(${leads.expectedValue}), 0)` })
    .from(leads)
    .where(and(where, openCondition, isNotNull(leads.expectedValue)));
  const avg = num(avgRow?.avg);
  if (avg <= 0) return 0;

  const [row] = await db
    .select({ value: count() })
    .from(leads)
    .where(
      and(
        where,
        openCondition,
        gte(leads.expectedValue, sql`${avg}`),
        sql`not exists (select 1 from lead_follow_ups lfu where lfu.lead_id = ${leads.id} and lfu.status = 'PENDING')`,
      ),
    );
  return row?.value ?? 0;
}

export interface LeadInsight {
  tone: 'positive' | 'warning';
  message: string;
}

function buildInsights(parts: {
  kpis: Awaited<ReturnType<typeof getKpis>>;
  followUpActivity: Awaited<ReturnType<typeof getFollowUpActivity>>;
  sourcePerformance: Awaited<ReturnType<typeof getFilteredSourcePerformance>>;
  divisionAnalytics: Awaited<ReturnType<typeof getDivisionAnalytics>>;
  highValueNoFollowUp: number;
}): LeadInsight[] {
  const insights: LeadInsight[] = [];

  if (parts.kpis.new.growthPercent !== null && parts.kpis.new.growthPercent !== 0) {
    const up = parts.kpis.new.growthPercent > 0;
    insights.push({
      tone: up ? 'positive' : 'warning',
      message: `New lead creation ${up ? 'increased' : 'decreased'} ${Math.abs(parts.kpis.new.growthPercent)}% versus the previous period.`,
    });
  }

  if (parts.followUpActivity.overdue > 0) {
    insights.push({ tone: 'warning', message: `${parts.followUpActivity.overdue} follow-up${parts.followUpActivity.overdue === 1 ? ' is' : 's are'} overdue.` });
  }

  const bestSource = parts.sourcePerformance.filter((s) => s.count >= 3).sort((a, b) => b.conversionRate - a.conversionRate)[0];
  if (bestSource && bestSource.conversionRate > 0) {
    insights.push({ tone: 'positive', message: `${bestSource.source} leads have the highest conversion rate (${bestSource.conversionRate}%).` });
  }

  if (parts.highValueNoFollowUp > 0) {
    insights.push({
      tone: 'warning',
      message: `${parts.highValueNoFollowUp} above-average-value lead${parts.highValueNoFollowUp === 1 ? ' has' : 's have'} no follow-up scheduled.`,
    });
  }

  const bestDivision = parts.divisionAnalytics[0];
  if (bestDivision && bestDivision.pipelineValue > 0) {
    insights.push({ tone: 'positive', message: `${bestDivision.customerName} — ${bestDivision.divisionName} generated the highest pipeline value among divisions.` });
  }

  return insights;
}

/* ------------------------------- Orchestrator ------------------------------- */
export async function getLeadDashboardOverview(tenantId: string, filters: LeadDashboardFilters, granularity: TrendGranularity = 'monthly') {
  const [kpis, funnel, trend, sourcePerformance, statusDistribution, temperature, followUpActivity, followUpTrend, salesPerformance, recentLeads, todaysFollowUps, pipelineValueBreakdown, divisionAnalytics, highValueNoFollowUp] =
    await Promise.all([
      getKpis(tenantId, filters),
      getPipelineFunnel(tenantId, filters),
      getFilteredTrend(tenantId, filters, granularity),
      getFilteredSourcePerformance(tenantId, filters),
      getFilteredStatusDistribution(tenantId, filters),
      getFilteredTemperature(tenantId, filters),
      getFollowUpActivity(tenantId, filters),
      getFollowUpTrend(tenantId, filters),
      getSalesPersonPerformance(tenantId, filters),
      getRecentLeads(tenantId, filters),
      getTodaysFollowUps(tenantId, filters),
      getPipelineValueBreakdown(tenantId, filters),
      getDivisionAnalytics(tenantId, filters),
      getHighValueNoFollowUpCount(tenantId, filters),
    ]);

  const insights = buildInsights({ kpis, followUpActivity, sourcePerformance, divisionAnalytics, highValueNoFollowUp });

  return {
    kpis,
    funnel,
    trend,
    sourcePerformance,
    statusDistribution,
    temperature,
    followUpActivity,
    followUpTrend,
    salesPerformance: salesPerformance.slice(0, 20),
    topPerformers: salesPerformance.slice(0, 3),
    recentLeads,
    todaysFollowUps,
    pipelineValueBreakdown,
    divisionAnalytics,
    insights,
  };
}
