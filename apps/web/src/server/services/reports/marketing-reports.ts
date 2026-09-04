import { and, desc, eq, gte, isNull, lte, sql, type SQL } from 'drizzle-orm';
import { PERMISSIONS } from '@pon/shared';
import { campaigns, db, leads, marketingChannels, marketingConsents } from '../../db';
import type { ReportSpec } from './report-registry';

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const round2 = (v: number) => Math.round(v * 100) / 100;
const paged = <T>(rows: T[], query: { page: number; pageSize: number }) =>
  rows.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);

function sumColumns(rows: Record<string, unknown>[], keys: string[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const key of keys) totals[key] = round2(rows.reduce((s, r) => s + num(r[key]), 0));
  return totals;
}

/** Filters shared by every campaign-based report. */
function campaignConditions(tenantId: string, q: Record<string, string | undefined>): SQL[] {
  const c: SQL[] = [eq(campaigns.tenantId, tenantId), isNull(campaigns.deletedAt)];
  if (q['dateFrom']) c.push(gte(campaigns.startDate, q['dateFrom']));
  if (q['dateTo']) c.push(lte(campaigns.startDate, q['dateTo']));
  if (q['campaignId']) c.push(eq(campaigns.id, q['campaignId']));
  if (q['channelId']) c.push(eq(campaigns.channelId, q['channelId']));
  if (q['campaignTypeId']) c.push(eq(campaigns.campaignTypeId, q['campaignTypeId']));
  if (q['status']) c.push(eq(campaigns.status, q['status'] as never));
  return c;
}

/**
 * The per-campaign figures, each as a correlated subquery.
 *
 * The outer reference is written as literal `campaigns.id`, NOT as an
 * interpolated `${campaigns.id}`. Drizzle qualifies a column only when the
 * query has a join: on a single-table select it renders bare `"id"`, which
 * inside a correlated subquery resolves to the *inner* table's id. The
 * condition then reads `e.campaign_id = e.id`, is false for every row, and
 * returns zero with no error at all. Two reports here silently reported no
 * spend and no audience until this was traced.
 *
 * Spend is posted expenses only, everywhere here. A campaign's cost is what was
 * approved and posted — counting drafts would let an unapproved figure into a
 * cost-per-lead that someone reports upward.
 */
const postedSpend = () => sql<string>`(
  select coalesce(sum(e.amount), 0) from campaign_expenses e
  where e.campaign_id = campaigns.id and e.status = 'POSTED' and e.deleted_at is null
)`;

const leadsGenerated = () => sql<number>`(
  select count(*)::int from leads l
  where l.campaign_id = campaigns.id and l.deleted_at is null
)`;

/** Converted is read from status behaviour, so a renamed status still counts. */
const convertedLeads = () => sql<number>`(
  select count(*)::int from leads l
  where l.campaign_id = campaigns.id and l.deleted_at is null
    and exists (select 1 from lead_statuses s where s.id = l.lead_status_id and s.behaviour = 'CONVERTED')
)`;

const revenue = () => sql<string>`(
  select coalesce(sum(l.converted_value), 0) from leads l
  where l.campaign_id = campaigns.id and l.deleted_at is null
)`;

const audienceSize = () => sql<number>`(
  select count(*)::int from campaign_members m where m.campaign_id = campaigns.id
)`;

const respondedCount = () => sql<number>`(
  select count(*)::int from campaign_members m
  where m.campaign_id = campaigns.id and m.response <> 'PENDING'
)`;

const campaignPerformance: ReportSpec = {
  id: 'campaign-performance',
  name: 'Campaign Performance',
  group: 'MARKETING',
  description: 'Every campaign with its audience, leads, spend and return.',
  note: 'Spend counts posted expenses only. Cost per lead is blank where no leads were generated.',
  permission: PERMISSIONS.CAMPAIGN_VIEW,
  filters: ['dateFrom', 'dateTo', 'campaignId', 'channelId', 'campaignTypeId', 'status'],
  columns: [
    { key: 'campaignNumber', label: 'Number' },
    { key: 'campaignName', label: 'Campaign' },
    { key: 'channelName', label: 'Channel' },
    { key: 'status', label: 'Status', type: 'status' },
    { key: 'audience', label: 'Audience', type: 'number', total: true },
    { key: 'responded', label: 'Responded', type: 'number', total: true },
    { key: 'responseRate', label: 'Response %', type: 'number' },
    { key: 'leads', label: 'Leads', type: 'number', total: true },
    { key: 'converted', label: 'Converted', type: 'number', total: true },
    { key: 'spend', label: 'Spend', type: 'money', total: true },
    { key: 'revenue', label: 'Revenue', type: 'money', total: true },
    { key: 'costPerLead', label: 'Cost/Lead', type: 'money' },
    { key: 'roi', label: 'ROI %', type: 'number' },
  ],
  async run(tenantId, q) {
    const raw = await db
      .select({
        campaignNumber: campaigns.campaignNumber,
        campaignName: campaigns.campaignName,
        channelName: marketingChannels.name,
        status: campaigns.status,
        audience: audienceSize(),
        responded: respondedCount(),
        leads: leadsGenerated(),
        converted: convertedLeads(),
        spend: postedSpend(),
        revenue: revenue(),
      })
      .from(campaigns)
      .leftJoin(marketingChannels, eq(marketingChannels.id, campaigns.channelId))
      .where(and(...campaignConditions(tenantId, q as never)))
      .orderBy(desc(campaigns.startDate), desc(campaigns.createdAt));

    const rows = raw.map((r) => {
      const spend = round2(num(r.spend));
      const rev = round2(num(r.revenue));
      return {
        ...r,
        spend,
        revenue: rev,
        responseRate: r.audience === 0 ? 0 : round2((r.responded / r.audience) * 100),
        // Null rather than zero: "no data" and "free" are not the same claim.
        costPerLead: r.leads === 0 ? null : round2(spend / r.leads),
        roi: spend === 0 ? null : round2(((rev - spend) / spend) * 100),
      };
    });

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['audience', 'responded', 'leads', 'converted', 'spend', 'revenue']),
      total: rows.length,
    };
  },
};

const channelEffectiveness: ReportSpec = {
  id: 'channel-effectiveness',
  name: 'Channel Effectiveness',
  group: 'MARKETING',
  description: 'Which channels actually produce leads, and what each lead costs there.',
  permission: PERMISSIONS.CAMPAIGN_VIEW,
  filters: ['dateFrom', 'dateTo', 'campaignTypeId'],
  columns: [
    { key: 'channelName', label: 'Channel' },
    { key: 'campaignCount', label: 'Campaigns', type: 'number', total: true },
    { key: 'audience', label: 'Audience', type: 'number', total: true },
    { key: 'leads', label: 'Leads', type: 'number', total: true },
    { key: 'converted', label: 'Converted', type: 'number', total: true },
    { key: 'conversionRate', label: 'Conversion %', type: 'number' },
    { key: 'spend', label: 'Spend', type: 'money', total: true },
    { key: 'costPerLead', label: 'Cost/Lead', type: 'money' },
  ],
  async run(tenantId, q) {
    const raw = await db
      .select({
        channelName: sql<string>`coalesce(${marketingChannels.name}, 'No channel')`,
        audience: audienceSize(),
        leads: leadsGenerated(),
        converted: convertedLeads(),
        spend: postedSpend(),
      })
      .from(campaigns)
      .leftJoin(marketingChannels, eq(marketingChannels.id, campaigns.channelId))
      .where(and(...campaignConditions(tenantId, q as never)));

    // Grouped here rather than in SQL because each figure is its own subquery
    // against the campaign row; folding them into a GROUP BY would need the
    // whole set of correlated subqueries repeated in the grouping expression.
    interface ChannelTotals {
      campaignCount: number;
      audience: number;
      leads: number;
      converted: number;
      spend: number;
    }

    const byChannel = new Map<string, ChannelTotals>();
    for (const r of raw) {
      const acc = byChannel.get(r.channelName) ?? {
        campaignCount: 0, audience: 0, leads: 0, converted: 0, spend: 0,
      };
      acc.campaignCount += 1;
      acc.audience += r.audience;
      acc.leads += r.leads;
      acc.converted += r.converted;
      acc.spend += num(r.spend);
      byChannel.set(r.channelName, acc);
    }

    const rows = [...byChannel.entries()]
      .map(([channelName, acc]) => ({
        channelName,
        ...acc,
        spend: round2(acc.spend),
        conversionRate: acc.leads === 0 ? 0 : round2((acc.converted / acc.leads) * 100),
        costPerLead: acc.leads === 0 ? null : round2(acc.spend / acc.leads),
      }))
      .sort((a, b) => b.leads - a.leads);

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['campaignCount', 'audience', 'leads', 'converted', 'spend']),
      total: rows.length,
    };
  },
};

const budgetVsActual: ReportSpec = {
  id: 'campaign-budget-variance',
  name: 'Campaign Budget vs Actual',
  group: 'MARKETING',
  description: 'Planned budget against posted spend, with what is still awaiting approval.',
  note: 'Pending covers draft, submitted and approved expenses — none of them counts against the budget until posted.',
  permission: PERMISSIONS.CAMPAIGN_VIEW,
  filters: ['dateFrom', 'dateTo', 'campaignId', 'channelId', 'status'],
  columns: [
    { key: 'campaignNumber', label: 'Number' },
    { key: 'campaignName', label: 'Campaign' },
    { key: 'status', label: 'Status', type: 'status' },
    { key: 'plannedBudget', label: 'Planned', type: 'money', total: true },
    { key: 'posted', label: 'Posted', type: 'money', total: true },
    { key: 'pending', label: 'Pending', type: 'money', total: true },
    { key: 'remaining', label: 'Remaining', type: 'money', total: true },
    { key: 'utilisation', label: 'Used %', type: 'number' },
  ],
  async run(tenantId, q) {
    const raw = await db
      .select({
        campaignNumber: campaigns.campaignNumber,
        campaignName: campaigns.campaignName,
        status: campaigns.status,
        plannedBudget: campaigns.plannedBudget,
        posted: postedSpend(),
        pending: sql<string>`(
          select coalesce(sum(e.amount), 0) from campaign_expenses e
          where e.campaign_id = campaigns.id
            and e.status in ('DRAFT', 'SUBMITTED', 'APPROVED')
            and e.deleted_at is null
        )`,
      })
      .from(campaigns)
      .where(and(...campaignConditions(tenantId, q as never)))
      .orderBy(desc(campaigns.plannedBudget));

    const rows = raw.map((r) => {
      const planned = round2(num(r.plannedBudget));
      const posted = round2(num(r.posted));
      return {
        ...r,
        plannedBudget: planned,
        posted,
        pending: round2(num(r.pending)),
        remaining: round2(planned - posted),
        utilisation: planned === 0 ? 0 : round2((posted / planned) * 100),
      };
    });

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['plannedBudget', 'posted', 'pending', 'remaining']),
      total: rows.length,
    };
  },
};

const responseAnalysis: ReportSpec = {
  id: 'campaign-response-analysis',
  name: 'Campaign Response Analysis',
  group: 'MARKETING',
  description: 'How each campaign audience responded, broken down by outcome.',
  permission: PERMISSIONS.CAMPAIGN_VIEW,
  filters: ['dateFrom', 'dateTo', 'campaignId', 'channelId'],
  columns: [
    { key: 'campaignName', label: 'Campaign' },
    { key: 'audience', label: 'Audience', type: 'number', total: true },
    { key: 'pending', label: 'Pending', type: 'number', total: true },
    { key: 'contacted', label: 'Contacted', type: 'number', total: true },
    { key: 'interested', label: 'Interested', type: 'number', total: true },
    { key: 'notInterested', label: 'Not Interested', type: 'number', total: true },
    { key: 'convertedCount', label: 'Converted', type: 'number', total: true },
    { key: 'unsubscribed', label: 'Unsubscribed', type: 'number', total: true },
    { key: 'responseRate', label: 'Response %', type: 'number' },
  ],
  async run(tenantId, q) {
    const byResponse = (value: string) => sql<number>`(
      select count(*)::int from campaign_members m
      where m.campaign_id = campaigns.id and m.response = ${value}
    )`;

    const raw = await db
      .select({
        campaignName: campaigns.campaignName,
        audience: audienceSize(),
        pending: byResponse('PENDING'),
        contacted: byResponse('CONTACTED'),
        interested: byResponse('INTERESTED'),
        notInterested: byResponse('NOT_INTERESTED'),
        convertedCount: byResponse('CONVERTED'),
        unsubscribed: byResponse('UNSUBSCRIBED'),
      })
      .from(campaigns)
      .where(and(...campaignConditions(tenantId, q as never)))
      .orderBy(desc(campaigns.createdAt));

    const rows = raw.map((r) => ({
      ...r,
      responseRate: r.audience === 0 ? 0 : round2(((r.audience - r.pending) / r.audience) * 100),
    }));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, [
        'audience', 'pending', 'contacted', 'interested', 'notInterested', 'convertedCount', 'unsubscribed',
      ]),
      total: rows.length,
    };
  },
};

const attribution: ReportSpec = {
  id: 'campaign-attribution',
  name: 'Campaign Lead Attribution',
  group: 'MARKETING',
  description: 'Leads credited to each campaign, and what became of them.',
  note: 'A lead is credited to the campaign that generated it, and carries that campaign’s lead source — so campaign and source reporting agree rather than counting the same lead twice.',
  permission: PERMISSIONS.CAMPAIGN_VIEW,
  filters: ['dateFrom', 'dateTo', 'campaignId', 'assignedTo'],
  columns: [
    { key: 'leadNumber', label: 'Lead No' },
    { key: 'leadName', label: 'Lead' },
    { key: 'companyName', label: 'Company' },
    { key: 'campaignNumber', label: 'Campaign No' },
    { key: 'campaignName', label: 'Campaign' },
    { key: 'channelName', label: 'Channel' },
    { key: 'statusName', label: 'Status', type: 'status' },
    { key: 'expectedValue', label: 'Expected', type: 'money', total: true },
    { key: 'convertedValue', label: 'Converted', type: 'money', total: true },
    { key: 'createdAt', label: 'Created', type: 'date' },
  ],
  async run(tenantId, q) {
    const conditions: SQL[] = [
      eq(leads.tenantId, tenantId),
      isNull(leads.deletedAt),
      // Only campaign-generated leads belong in an attribution report.
      sql`${leads.campaignId} is not null`,
    ];
    if (q['dateFrom']) conditions.push(gte(leads.createdAt, new Date(q['dateFrom'])));
    if (q['dateTo']) conditions.push(lte(leads.createdAt, new Date(q['dateTo'])));
    if (q['campaignId']) conditions.push(eq(leads.campaignId, q['campaignId']));
    if (q['assignedTo']) conditions.push(eq(leads.assignedTo, q['assignedTo']));

    const rows = await db
      .select({
        leadNumber: leads.leadNumber,
        leadName: leads.leadName,
        companyName: leads.companyName,
        campaignNumber: campaigns.campaignNumber,
        campaignName: campaigns.campaignName,
        channelName: marketingChannels.name,
        statusName: sql<string>`(select s.name from lead_statuses s where s.id = ${leads.leadStatusId})`,
        expectedValue: leads.expectedValue,
        convertedValue: leads.convertedValue,
        createdAt: leads.createdAt,
      })
      .from(leads)
      .leftJoin(campaigns, eq(campaigns.id, leads.campaignId))
      .leftJoin(marketingChannels, eq(marketingChannels.id, campaigns.channelId))
      .where(and(...conditions))
      .orderBy(desc(leads.createdAt));

    return {
      rows: paged(rows, q),
      totals: sumColumns(rows, ['expectedValue', 'convertedValue']),
      total: rows.length,
    };
  },
};

const consentRegister: ReportSpec = {
  id: 'marketing-consent-register',
  name: 'Marketing Consent Register',
  group: 'MARKETING',
  description: 'Where every lead and contact currently stands on each channel.',
  note: 'Consent is an append-only log; this shows only the most recent decision per person per channel. Earlier decisions are never deleted.',
  permission: PERMISSIONS.CONSENT_VIEW,
  filters: ['dateFrom', 'dateTo', 'consentChannel', 'status'],
  columns: [
    { key: 'subjectName', label: 'Who' },
    { key: 'subjectRef', label: 'Reference' },
    { key: 'subjectType', label: 'Type', type: 'badge' },
    { key: 'channel', label: 'Channel', type: 'badge' },
    { key: 'status', label: 'Decision', type: 'status' },
    { key: 'source', label: 'Source' },
    { key: 'reason', label: 'Reason' },
    { key: 'recordedAt', label: 'Recorded', type: 'date' },
  ],
  async run(tenantId, q) {
    const conditions: SQL[] = [eq(marketingConsents.tenantId, tenantId)];
    if (q['dateFrom']) conditions.push(gte(marketingConsents.recordedAt, new Date(q['dateFrom'])));
    if (q['dateTo']) conditions.push(lte(marketingConsents.recordedAt, new Date(q['dateTo'])));
    if (q['consentChannel']) conditions.push(eq(marketingConsents.channel, q['consentChannel'] as never));

    const history = await db
      .select({
        leadId: marketingConsents.leadId,
        contactId: marketingConsents.contactId,
        channel: marketingConsents.channel,
        status: marketingConsents.status,
        source: marketingConsents.source,
        reason: marketingConsents.reason,
        recordedAt: marketingConsents.recordedAt,
        subjectName: sql<string>`coalesce(
          (select l.lead_name from leads l where l.id = ${marketingConsents.leadId}),
          (select c.contact_name from contacts c where c.id = ${marketingConsents.contactId}),
          'Unknown'
        )`,
        subjectRef: sql<string>`coalesce(
          (select l.lead_number from leads l where l.id = ${marketingConsents.leadId}),
          (select cu.customer_code from contacts c join customers cu on cu.id = c.customer_id
           where c.id = ${marketingConsents.contactId}),
          '—'
        )`,
      })
      .from(marketingConsents)
      .where(and(...conditions))
      .orderBy(desc(marketingConsents.recordedAt), desc(marketingConsents.id));

    // Newest first, so the first row seen for a (subject, channel) is current.
    const seen = new Set<string>();
    let rows = history
      .filter((r) => {
        const key = `${r.leadId ?? r.contactId}:${r.channel}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((r) => ({ ...r, subjectType: r.leadId ? 'Lead' : 'Contact' }));

    // Applied after the reduction: filtering the log first would promote a
    // superseded decision to look like the current one.
    if (q['status']) rows = rows.filter((r) => r.status === q['status']);

    return { rows: paged(rows, q), totals: {}, total: rows.length };
  },
};

export const MARKETING_REPORT_SPECS: ReportSpec[] = [
  campaignPerformance,
  channelEffectiveness,
  budgetVsActual,
  responseAnalysis,
  attribution,
  consentRegister,
];
