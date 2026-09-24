import { and, count, eq, gte, isNull, lte, sql, type SQL } from 'drizzle-orm';
import {
  customers,
  db,
  leadFollowUps,
  leadSources,
  leadStages,
  leadStatuses,
  leadTemperatures,
  leads,
  opportunities,
  users,
} from '../db';

export interface CrmDashboardFilters {
  dateFrom?: string;
  dateTo?: string;
  /** What the date range filters against — see `LeadListQuery.dateBasis`. Absent behaves as `CREATED`. */
  dateBasis?: 'CREATED' | 'FOLLOW_UP';
  assignedTo?: string;
  /** Multiple salespeople at once — the top-bar "Sales Person" filter, kept alongside the single-value `assignedTo` other callers already pass. */
  assignedToIds?: string[];
  territoryId?: string;
  /** The linked Customer's own type — a lead/opportunity with no Customer yet never matches. */
  customerTypeIds?: string[];
  /** One box searching company name, contact person, mobile, email, lead number and opportunity number. */
  search?: string;
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/** `column in (...)`, built the same safe way as `lead.service.ts`'s equivalent: an interpolated array expands to a parameter list, not a bound array, so the id list is joined into its own parenthesised group. */
function inList(ids: string[]): SQL {
  return sql.join(ids.map((id) => sql`${id}`), sql`, `);
}

/** The linked Customer's own type, correlated from either `leads` or `opportunities` via whichever `customerId` column the caller passes. */
function customerTypeCondition(customerIdColumn: SQL, customerTypeIds: string[]): SQL {
  return sql`exists (select 1 from customers c where c.id = ${customerIdColumn} and c.customer_type_id in (${inList(customerTypeIds)}))`;
}

/** Shared scope for leads, so every card and chart shows the same slice. */
function leadScope(tenantId: string, f: CrmDashboardFilters): SQL[] {
  const c: SQL[] = [eq(leads.tenantId, tenantId), isNull(leads.deletedAt)];
  if (f.dateBasis === 'FOLLOW_UP') {
    if (f.dateFrom) c.push(sql`exists (select 1 from lead_follow_ups lfu where lfu.lead_id = ${leads.id} and lfu.follow_up_date >= ${f.dateFrom})`);
    if (f.dateTo) c.push(sql`exists (select 1 from lead_follow_ups lfu where lfu.lead_id = ${leads.id} and lfu.follow_up_date <= ${f.dateTo})`);
  } else {
    if (f.dateFrom) c.push(gte(leads.createdAt, new Date(f.dateFrom)));
    if (f.dateTo) c.push(lte(leads.createdAt, new Date(f.dateTo)));
  }
  if (f.assignedTo) c.push(eq(leads.assignedTo, f.assignedTo));
  if (f.assignedToIds?.length) c.push(sql`${leads.assignedTo} in (${inList(f.assignedToIds)})`);
  if (f.territoryId) c.push(eq(leads.territoryId, f.territoryId));
  if (f.customerTypeIds?.length) c.push(customerTypeCondition(sql`${leads.customerId}`, f.customerTypeIds));
  if (f.search) {
    const term = `%${f.search}%`;
    c.push(
      sql`(
        ${leads.companyName} ilike ${term}
        or ${leads.contactPerson} ilike ${term}
        or ${leads.mobile} ilike ${term}
        or ${leads.email} ilike ${term}
        or ${leads.leadNumber} ilike ${term}
        or exists (select 1 from opportunities o where o.lead_id = ${leads.id} and o.opportunity_number ilike ${term})
      )`,
    );
  }
  return c;
}

function opportunityScope(tenantId: string, f: CrmDashboardFilters): SQL[] {
  const c: SQL[] = [eq(opportunities.tenantId, tenantId), isNull(opportunities.deletedAt)];
  if (f.dateBasis === 'FOLLOW_UP') {
    if (f.dateFrom) c.push(sql`exists (select 1 from lead_follow_ups lfu where lfu.opportunity_id = ${opportunities.id} and lfu.follow_up_date >= ${f.dateFrom})`);
    if (f.dateTo) c.push(sql`exists (select 1 from lead_follow_ups lfu where lfu.opportunity_id = ${opportunities.id} and lfu.follow_up_date <= ${f.dateTo})`);
  } else {
    if (f.dateFrom) c.push(gte(opportunities.createdAt, new Date(f.dateFrom)));
    if (f.dateTo) c.push(lte(opportunities.createdAt, new Date(f.dateTo)));
  }
  if (f.assignedTo) c.push(eq(opportunities.assignedTo, f.assignedTo));
  if (f.assignedToIds?.length) c.push(sql`${opportunities.assignedTo} in (${inList(f.assignedToIds)})`);
  if (f.territoryId) c.push(eq(opportunities.territoryId, f.territoryId));
  if (f.customerTypeIds?.length) c.push(customerTypeCondition(sql`${opportunities.customerId}`, f.customerTypeIds));
  if (f.search) {
    const term = `%${f.search}%`;
    c.push(
      sql`(
        ${opportunities.companyName} ilike ${term}
        or ${opportunities.contactPerson} ilike ${term}
        or ${opportunities.mobile} ilike ${term}
        or ${opportunities.email} ilike ${term}
        or ${opportunities.opportunityNumber} ilike ${term}
      )`,
    );
  }
  return c;
}

/** A lead whose status carries this behaviour, whatever the tenant named it. */
const leadBehaviour = (b: string) =>
  sql`exists (select 1 from lead_statuses s where s.id = ${leads.leadStatusId} and s.behaviour = ${b})`;

const leadTemperature = (code: string) =>
  sql`exists (select 1 from lead_temperatures t where t.id = ${leads.leadTemperatureId} and t.code = ${code})`;

/**
 * Every KPI on the CRM dashboard, computed server-side.
 *
 * The counts key off status *behaviour* rather than labels, so a tenant that
 * renamed "Converted" still gets a correct conversion figure.
 */
export async function getCrmDashboardKpis(tenantId: string, f: CrmDashboardFilters) {
  const leadWhere = and(...leadScope(tenantId, f));
  const oppScope = opportunityScope(tenantId, f);

  const openDeals = sql`not exists (
    select 1 from lead_stages s
    where s.id = ${opportunities.stageId} and s.behaviour in ('CONVERTED', 'LOST')
  )`;
  const dealBehaviour = (b: string) =>
    sql`exists (select 1 from lead_stages s where s.id = ${opportunities.stageId} and s.behaviour = ${b})`;

  const today = new Date().toISOString().slice(0, 10);

  const [
    [totalLeads],
    [newLeads],
    [qualifiedLeads],
    [convertedLeads],
    [lostLeads],
    [hot],
    [warm],
    [cold],
    [openOpps],
    [pipeline],
    [wonRow],
    [lostRow],
    [overdueFollowUps],
    [customerCount],
    [newCustomerDeals],
    [exCustomerDeals],
    [repeatLeadDeals],
  ] = await Promise.all([
    db.select({ v: count() }).from(leads).where(leadWhere),
    db.select({ v: count() }).from(leads).where(and(leadWhere, leadBehaviour('OPEN'))),
    db.select({ v: count() }).from(leads).where(and(leadWhere, leadBehaviour('QUALIFIED'))),
    db.select({ v: count() }).from(leads).where(and(leadWhere, leadBehaviour('CONVERTED'))),
    db.select({ v: count() }).from(leads).where(and(leadWhere, leadBehaviour('LOST'))),
    db.select({ v: count() }).from(leads).where(and(leadWhere, leadTemperature('HOT'))),
    db.select({ v: count() }).from(leads).where(and(leadWhere, leadTemperature('WARM'))),
    db.select({ v: count() }).from(leads).where(and(leadWhere, leadTemperature('COLD'))),

    db.select({ v: count() }).from(opportunities).where(and(...oppScope, openDeals)),
    db
      .select({
        value: sql<string>`coalesce(sum(${opportunities.expectedValue}), 0)`,
        weighted: sql<string>`coalesce(sum(${opportunities.expectedValue} * ${opportunities.probabilityPercent} / 100), 0)`,
      })
      .from(opportunities)
      .where(and(...oppScope, openDeals)),
    db
      .select({ n: count(), value: sql<string>`coalesce(sum(${opportunities.closedValue}), 0)` })
      .from(opportunities)
      .where(and(...oppScope, dealBehaviour('CONVERTED'))),
    db
      .select({ n: count(), value: sql<string>`coalesce(sum(${opportunities.expectedValue}), 0)` })
      .from(opportunities)
      .where(and(...oppScope, dealBehaviour('LOST'))),

    db
      .select({ v: count() })
      .from(leadFollowUps)
      .where(
        and(
          eq(leadFollowUps.tenantId, tenantId),
          eq(leadFollowUps.status, 'PENDING'),
          // Overdue means the date has passed, not merely that it is pending.
          sql`${leadFollowUps.followUpDate} < ${today}`,
        ),
      ),
    db.select({ v: count() }).from(customers).where(and(eq(customers.tenantId, tenantId), isNull(customers.deletedAt))),
    // The shared new/ex/repeat classification - counted over Opportunities
    // here (unlike the Lead Dashboard's own count over Leads) since this
    // card's drill-down goes to the Opportunity list, not the Lead list.
    db.select({ v: count() }).from(opportunities).where(and(...oppScope, eq(opportunities.customerCategory, 'NEW_CUSTOMER'))),
    db.select({ v: count() }).from(opportunities).where(and(...oppScope, eq(opportunities.customerCategory, 'EX_CUSTOMER'))),
    db.select({ v: count() }).from(opportunities).where(and(...oppScope, eq(opportunities.customerCategory, 'REPEAT_LEAD'))),
  ]);

  const decidedLeads = (convertedLeads?.v ?? 0) + (lostLeads?.v ?? 0);
  const decidedDeals = (wonRow?.n ?? 0) + (lostRow?.n ?? 0);

  return {
    totalLeads: totalLeads?.v ?? 0,
    newLeads: newLeads?.v ?? 0,
    qualifiedLeads: qualifiedLeads?.v ?? 0,
    convertedLeads: convertedLeads?.v ?? 0,
    lostLeads: lostLeads?.v ?? 0,
    hotLeads: hot?.v ?? 0,
    warmLeads: warm?.v ?? 0,
    coldLeads: cold?.v ?? 0,

    openOpportunities: openOpps?.v ?? 0,
    pipelineValue: round2(num(pipeline?.value)).toFixed(2),
    weightedPipelineValue: round2(num(pipeline?.weighted)).toFixed(2),
    wonValue: round2(num(wonRow?.value)).toFixed(2),
    lostValue: round2(num(lostRow?.value)).toFixed(2),
    wonCount: wonRow?.n ?? 0,
    lostCount: lostRow?.n ?? 0,

    // Both rates are over decided records only — counting open ones in the
    // denominator would make a healthy pipeline look like poor performance.
    leadConversionRate: decidedLeads === 0 ? 0 : round2(((convertedLeads?.v ?? 0) / decidedLeads) * 100),
    dealWinRate: decidedDeals === 0 ? 0 : round2(((wonRow?.n ?? 0) / decidedDeals) * 100),

    overdueFollowUps: overdueFollowUps?.v ?? 0,
    totalCustomers: customerCount?.v ?? 0,

    newCustomerDeals: newCustomerDeals?.v ?? 0,
    exCustomerDeals: exCustomerDeals?.v ?? 0,
    repeatLeadDeals: repeatLeadDeals?.v ?? 0,
  };
}

/** Lead volume by month, for the trend chart. */
export async function getCrmLeadTrend(tenantId: string, f: CrmDashboardFilters) {
  const rows = await db
    .select({
      month: sql<string>`to_char(${leads.createdAt}, 'YYYY-MM')`,
      total: count(),
      converted: sql<number>`sum(case when exists (
        select 1 from lead_statuses s where s.id = ${leads.leadStatusId} and s.behaviour = 'CONVERTED'
      ) then 1 else 0 end)::int`,
    })
    .from(leads)
    .where(and(...leadScope(tenantId, f), gte(leads.createdAt, sql`now() - interval '12 months'`)))
    .groupBy(sql`to_char(${leads.createdAt}, 'YYYY-MM')`)
    .orderBy(sql`to_char(${leads.createdAt}, 'YYYY-MM')`);

  return rows.map((r) => ({ month: r.month, total: r.total, converted: r.converted }));
}

/** Lead counts by source, biggest first. */
export async function getCrmSourceBreakdown(tenantId: string, f: CrmDashboardFilters) {
  const rows = await db
    .select({
      source: sql<string>`coalesce(${leadSources.name}, 'Unspecified')`,
      total: count(),
      value: sql<string>`coalesce(sum(${leads.expectedValue}), 0)`,
    })
    .from(leads)
    .leftJoin(leadSources, eq(leadSources.id, leads.leadSourceId))
    .where(and(...leadScope(tenantId, f)))
    .groupBy(sql`coalesce(${leadSources.name}, 'Unspecified')`)
    .orderBy(sql`count(*) desc`);

  return rows.map((r) => ({ source: r.source, count: r.total, value: round2(num(r.value)) }));
}

/** Lead counts by status, in the tenant's own display order. */
export async function getCrmStatusBreakdown(tenantId: string, f: CrmDashboardFilters) {
  const rows = await db
    .select({
      status: sql<string>`coalesce(${leadStatuses.name}, 'Unclassified')`,
      colour: leadStatuses.colour,
      sortOrder: leadStatuses.sortOrder,
      total: count(),
    })
    .from(leads)
    .leftJoin(leadStatuses, eq(leadStatuses.id, leads.leadStatusId))
    .where(and(...leadScope(tenantId, f)))
    .groupBy(leadStatuses.name, leadStatuses.colour, leadStatuses.sortOrder)
    .orderBy(leadStatuses.sortOrder);

  return rows.map((r) => ({ status: r.status, colour: r.colour, count: r.total }));
}

/**
 * Deals and value per pipeline stage.
 *
 * Built from the stage master so empty stages still appear — a funnel that
 * silently drops its gaps misrepresents where deals are stuck.
 */
export async function getCrmPipelineFunnel(tenantId: string, f: CrmDashboardFilters) {
  const stages = await db
    .select()
    .from(leadStages)
    .where(and(eq(leadStages.tenantId, tenantId), isNull(leadStages.deletedAt), eq(leadStages.isActive, true)))
    .orderBy(leadStages.sortOrder);

  const deals = await db
    .select({
      stageId: opportunities.stageId,
      expectedValue: opportunities.expectedValue,
      probabilityPercent: opportunities.probabilityPercent,
    })
    .from(opportunities)
    .where(and(...opportunityScope(tenantId, f)));

  return stages.map((stage) => {
    const inStage = deals.filter((d) => d.stageId === stage.id);
    return {
      stage: stage.name,
      colour: stage.colour,
      probability: num(stage.probabilityPercent),
      count: inStage.length,
      value: round2(inStage.reduce((s, d) => s + num(d.expectedValue), 0)),
      weighted: round2(inStage.reduce((s, d) => s + (num(d.expectedValue) * num(d.probabilityPercent)) / 100, 0)),
    };
  });
}

/** Per-salesperson leads, wins and open pipeline. */
export async function getCrmSalespersonPerformance(tenantId: string, f: CrmDashboardFilters) {
  const rows = await db
    .select({
      owner: sql<string>`coalesce(${users.firstName} || ' ' || ${users.lastName}, 'Unassigned')`,
      total: count(),
      converted: sql<number>`sum(case when exists (
        select 1 from lead_statuses s where s.id = ${leads.leadStatusId} and s.behaviour = 'CONVERTED'
      ) then 1 else 0 end)::int`,
      lost: sql<number>`sum(case when exists (
        select 1 from lead_statuses s where s.id = ${leads.leadStatusId} and s.behaviour = 'LOST'
      ) then 1 else 0 end)::int`,
      value: sql<string>`coalesce(sum(${leads.expectedValue}), 0)`,
    })
    .from(leads)
    .leftJoin(users, eq(users.id, leads.assignedTo))
    .where(and(...leadScope(tenantId, f)))
    .groupBy(sql`coalesce(${users.firstName} || ' ' || ${users.lastName}, 'Unassigned')`)
    .orderBy(sql`count(*) desc`);

  return rows.map((r) => {
    const decided = r.converted + r.lost;
    return {
      owner: r.owner,
      total: r.total,
      converted: r.converted,
      lost: r.lost,
      value: round2(num(r.value)),
      conversionRate: decided === 0 ? 0 : round2((r.converted / decided) * 100),
    };
  });
}

/** Temperature split, in the tenant's display order. */
export async function getCrmTemperatureBreakdown(tenantId: string, f: CrmDashboardFilters) {
  const rows = await db
    .select({
      temperature: sql<string>`coalesce(${leadTemperatures.name}, 'Unspecified')`,
      colour: leadTemperatures.colour,
      total: count(),
    })
    .from(leads)
    .leftJoin(leadTemperatures, eq(leadTemperatures.id, leads.leadTemperatureId))
    .where(and(...leadScope(tenantId, f)))
    .groupBy(leadTemperatures.name, leadTemperatures.colour, leadTemperatures.sortOrder)
    .orderBy(leadTemperatures.sortOrder);

  return rows.map((r) => ({ temperature: r.temperature, colour: r.colour, count: r.total }));
}

/** Everything the dashboard needs, in one round trip. */
export async function getCrmDashboard(tenantId: string, f: CrmDashboardFilters) {
  const [kpis, trend, sources, statuses, funnel, salespeople, temperatures] = await Promise.all([
    getCrmDashboardKpis(tenantId, f),
    getCrmLeadTrend(tenantId, f),
    getCrmSourceBreakdown(tenantId, f),
    getCrmStatusBreakdown(tenantId, f),
    getCrmPipelineFunnel(tenantId, f),
    getCrmSalespersonPerformance(tenantId, f),
    getCrmTemperatureBreakdown(tenantId, f),
  ]);

  return { kpis, trend, sources, statuses, funnel, salespeople, temperatures };
}
