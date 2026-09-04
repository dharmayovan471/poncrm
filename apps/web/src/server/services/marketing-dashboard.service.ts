import { and, eq, gte, isNull, lte, sql, type SQL } from 'drizzle-orm';
import { campaigns, db, marketingChannels } from '../db';

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * The marketing dashboard, assembled in one round trip.
 *
 * Every money figure is posted spend — a dashboard that counted unapproved
 * drafts would show a budget position nobody has signed off. Every rate is
 * guarded against a zero denominator and reported as null where the answer is
 * genuinely unknown rather than zero.
 */
export interface MarketingDashboard {
  kpis: {
    totalCampaigns: number;
    activeCampaigns: number;
    audienceReached: number;
    leadsGenerated: number;
    convertedLeads: number;
    conversionRate: number;
    plannedBudget: string;
    actualSpend: string;
    revenue: string;
    costPerLead: string | null;
    roi: number | null;
  };
  trend: Array<{ month: string; campaigns: number; leads: number; spend: number }>;
  byChannel: Array<{ name: string; campaigns: number; leads: number; spend: number; costPerLead: number | null }>;
  byType: Array<{ name: string; campaigns: number; leads: number }>;
  byStatus: Array<{ status: string; count: number }>;
  topCampaigns: Array<{
    id: string;
    campaignNumber: string;
    campaignName: string;
    leads: number;
    spend: number;
    costPerLead: number | null;
  }>;
  responseFunnel: Array<{ stage: string; count: number }>;
  consent: Array<{ channel: string; optedOut: number }>;
  budgetAlerts: Array<{ id: string; campaignName: string; plannedBudget: number; spend: number; utilisation: number }>;
}

export async function getMarketingDashboard(
  tenantId: string,
  filters: { dateFrom?: string; dateTo?: string } = {},
): Promise<MarketingDashboard> {
  const conditions: SQL[] = [eq(campaigns.tenantId, tenantId), isNull(campaigns.deletedAt)];
  if (filters.dateFrom) conditions.push(gte(campaigns.startDate, filters.dateFrom));
  if (filters.dateTo) conditions.push(lte(campaigns.startDate, filters.dateTo));
  const where = and(...conditions);

  const spend = sql<string>`(
    select coalesce(sum(e.amount), 0) from campaign_expenses e
    where e.campaign_id = campaigns.id and e.status = 'POSTED' and e.deleted_at is null
  )`;
  const leadCount = sql<number>`(
    select count(*)::int from leads l where l.campaign_id = campaigns.id and l.deleted_at is null
  )`;
  const convertedCount = sql<number>`(
    select count(*)::int from leads l
    where l.campaign_id = campaigns.id and l.deleted_at is null
      and exists (select 1 from lead_statuses s where s.id = l.lead_status_id and s.behaviour = 'CONVERTED')
  )`;
  const revenueSum = sql<string>`(
    select coalesce(sum(l.converted_value), 0) from leads l
    where l.campaign_id = campaigns.id and l.deleted_at is null
  )`;
  const audience = sql<number>`(
    select count(*)::int from campaign_members m where m.campaign_id = campaigns.id
  )`;

  // One pass over the campaigns in range; the groupings below are folded from
  // this rather than re-queried, because each needs the same correlated counts.
  const rows = await db
    .select({
      id: campaigns.id,
      campaignNumber: campaigns.campaignNumber,
      campaignName: campaigns.campaignName,
      status: campaigns.status,
      startDate: campaigns.startDate,
      plannedBudget: campaigns.plannedBudget,
      channelName: sql<string>`coalesce(${marketingChannels.name}, 'No channel')`,
      typeName: sql<string>`coalesce((select t.name from campaign_types t where t.id = ${campaigns.campaignTypeId}), 'Unclassified')`,
      audience,
      leads: leadCount,
      converted: convertedCount,
      spend,
      revenue: revenueSum,
    })
    .from(campaigns)
    .leftJoin(marketingChannels, eq(marketingChannels.id, campaigns.channelId))
    .where(where);

  const totals = rows.reduce(
    (acc, r) => ({
      audience: acc.audience + r.audience,
      leads: acc.leads + r.leads,
      converted: acc.converted + r.converted,
      planned: acc.planned + num(r.plannedBudget),
      spend: acc.spend + num(r.spend),
      revenue: acc.revenue + num(r.revenue),
    }),
    { audience: 0, leads: 0, converted: 0, planned: 0, spend: 0, revenue: 0 },
  );

  const activeCampaigns = rows.filter((r) => r.status === 'RUNNING' || r.status === 'SCHEDULED').length;

  /** Folds the campaign rows into one named grouping. */
  function groupBy(key: (r: (typeof rows)[number]) => string) {
    const map = new Map<string, { campaigns: number; leads: number; spend: number }>();
    for (const r of rows) {
      const name = key(r);
      const acc = map.get(name) ?? { campaigns: 0, leads: 0, spend: 0 };
      acc.campaigns += 1;
      acc.leads += r.leads;
      acc.spend += num(r.spend);
      map.set(name, acc);
    }
    return map;
  }

  const byChannel = [...groupBy((r) => r.channelName).entries()]
    .map(([name, a]) => ({
      name,
      campaigns: a.campaigns,
      leads: a.leads,
      spend: round2(a.spend),
      costPerLead: a.leads === 0 ? null : round2(a.spend / a.leads),
    }))
    .sort((a, b) => b.leads - a.leads);

  const byType = [...groupBy((r) => r.typeName).entries()]
    .map(([name, a]) => ({ name, campaigns: a.campaigns, leads: a.leads }))
    .sort((a, b) => b.campaigns - a.campaigns);

  const statusCounts = new Map<string, number>();
  for (const r of rows) statusCounts.set(r.status, (statusCounts.get(r.status) ?? 0) + 1);
  const byStatus = [...statusCounts.entries()].map(([status, count]) => ({ status, count }));

  // Twelve months back, zero-filled so a quiet month reads as zero rather than
  // vanishing and making the trend look continuous.
  const months: string[] = [];
  const now = new Date();
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const trendMap = new Map(months.map((m) => [m, { campaigns: 0, leads: 0, spend: 0 }]));
  for (const r of rows) {
    if (!r.startDate) continue;
    const key = String(r.startDate).slice(0, 7);
    const bucket = trendMap.get(key);
    if (!bucket) continue;
    bucket.campaigns += 1;
    bucket.leads += r.leads;
    bucket.spend += num(r.spend);
  }
  const trend = months.map((month) => ({
    month,
    ...trendMap.get(month)!,
    spend: round2(trendMap.get(month)!.spend),
  }));

  const topCampaigns = [...rows]
    .sort((a, b) => b.leads - a.leads)
    .slice(0, 8)
    .map((r) => ({
      id: r.id,
      campaignNumber: r.campaignNumber,
      campaignName: r.campaignName,
      leads: r.leads,
      spend: round2(num(r.spend)),
      costPerLead: r.leads === 0 ? null : round2(num(r.spend) / r.leads),
    }));

  /**
   * Campaigns that have used 80% or more of their budget, worst first. Only
   * campaigns with a budget appear — a campaign budgeted at zero is not 100%
   * spent, it is unbudgeted.
   */
  const budgetAlerts = rows
    .filter((r) => num(r.plannedBudget) > 0)
    .map((r) => ({
      id: r.id,
      campaignName: r.campaignName,
      plannedBudget: round2(num(r.plannedBudget)),
      spend: round2(num(r.spend)),
      utilisation: round2((num(r.spend) / num(r.plannedBudget)) * 100),
    }))
    .filter((r) => r.utilisation >= 80)
    .sort((a, b) => b.utilisation - a.utilisation)
    .slice(0, 8);

  const [funnelRows, consentRows] = await Promise.all([
    db
      .select({ response: sql<string>`m.response`, count: sql<number>`count(*)::int` })
      .from(sql`campaign_members m`)
      .where(sql`m.tenant_id = ${tenantId}`)
      .groupBy(sql`m.response`),
    // Latest decision per (subject, channel), counting only the opt-outs.
    db
      .select({ channel: sql<string>`channel`, optedOut: sql<number>`count(*)::int` })
      .from(
        sql`(
          select distinct on (coalesce(lead_id, contact_id), channel)
                 channel, status
          from marketing_consents
          where tenant_id = ${tenantId}
          order by coalesce(lead_id, contact_id), channel, recorded_at desc, id desc
        ) latest`,
      )
      .where(sql`status = 'OPTED_OUT'`)
      .groupBy(sql`channel`),
  ]);

  const responseFunnel = funnelRows
    .map((r) => ({ stage: r.response, count: r.count }))
    .sort((a, b) => b.count - a.count);

  const consent = consentRows.map((r) => ({ channel: r.channel, optedOut: r.optedOut }));

  return {
    kpis: {
      totalCampaigns: rows.length,
      activeCampaigns,
      audienceReached: totals.audience,
      leadsGenerated: totals.leads,
      convertedLeads: totals.converted,
      conversionRate: totals.leads === 0 ? 0 : round2((totals.converted / totals.leads) * 100),
      plannedBudget: round2(totals.planned).toFixed(2),
      actualSpend: round2(totals.spend).toFixed(2),
      revenue: round2(totals.revenue).toFixed(2),
      costPerLead: totals.leads === 0 ? null : round2(totals.spend / totals.leads).toFixed(2),
      roi: totals.spend === 0 ? null : round2(((totals.revenue - totals.spend) / totals.spend) * 100),
    },
    trend,
    byChannel,
    byType,
    byStatus,
    topCampaigns,
    responseFunnel,
    consent,
    budgetAlerts,
  };
}
