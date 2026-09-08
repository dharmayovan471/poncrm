import { sql } from 'drizzle-orm';
import { PERMISSIONS, type PermissionCode } from '@pon/shared';
import { db } from '../../db';

/**
 * The assistant's entire vocabulary: a fixed, whitelisted set of questions it
 * can answer.
 *
 * This file is the security boundary, and it is deliberately boring. Every tool
 * is a hand-written, tenant-scoped query. There is no query builder, no
 * user-supplied SQL fragment, and no code path that could ever execute a
 * statement the assistant composed. Adding a capability means adding a function
 * here and nothing else — which is exactly the property that makes "the chatbot
 * must never directly query PostgreSQL" true by construction rather than by
 * discipline.
 *
 * `tenantId` is always supplied by the caller from the authenticated request
 * context; it is never a parameter the asker can influence. Each tool also
 * declares the permission it needs, so the assistant can never surface data the
 * same user could not open in the UI.
 */

export interface ToolResult {
  /** The sentence shown in the chat. Built from a template, never generated. */
  answer: string;
  /** Structured rows for the chat card, when the answer has detail worth listing. */
  rows?: Array<{ id?: string; label: string; value?: string; href?: string }>;
  /** Where the figures came from, so an answer can always be checked. */
  source: string;
}

export interface AssistantTool {
  name: string;
  /** Shown in the "what can I ask?" list. */
  example: string;
  description: string;
  permission: PermissionCode;
  run: (ctx: ToolContext) => Promise<ToolResult>;
}

export interface ToolContext {
  tenantId: string;
  userId: string | null;
  /** Numbers pulled out of the question by the router, e.g. a "top 5". */
  limit: number;
}

const money = (value: number) => value.toLocaleString('en-IN', { maximumFractionDigits: 0 });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Only ever counts records the tenant still has open — the same rule the AI module uses. */
const OPEN_LEAD_SQL = sql`coalesce(s.behaviour, 'OPEN') not in ('CONVERTED', 'LOST')`;

const leadCountByTemperature: AssistantTool = {
  name: 'lead_count_by_temperature',
  example: 'How many hot leads do I have?',
  description: 'Counts open leads by temperature (hot, warm, cold).',
  permission: PERMISSIONS.LEAD_VIEW,
  run: async ({ tenantId }) => {
    const rows = await db.execute<{ name: string; n: number }>(sql`
      select coalesce(t.name, 'Not set') as name, count(*)::int as n
      from leads l
      left join lead_statuses s on s.id = l.lead_status_id
      left join lead_temperatures t on t.id = l.lead_temperature_id
      where l.tenant_id = ${tenantId} and l.deleted_at is null and ${OPEN_LEAD_SQL}
      group by 1
      order by n desc
    `);
    const total = rows.rows.reduce((sum, r) => sum + Number(r.n), 0);
    return {
      answer: `You have ${plural(total, 'open lead', 'open leads')}, broken down by temperature below.`,
      rows: rows.rows.map((r) => ({ label: r.name, value: String(r.n) })),
      source: 'Open leads grouped by temperature',
    };
  },
};

const leadsNeedingFollowUp: AssistantTool = {
  name: 'leads_needing_follow_up',
  example: 'Which follow-ups are overdue?',
  description: 'Lists pending follow-ups that are overdue or due today.',
  permission: PERMISSIONS.LEAD_VIEW,
  run: async ({ tenantId, limit }) => {
    const rows = await db.execute<{ id: string; name: string; follow_up_date: string; overdue: boolean }>(sql`
      select l.id, l.lead_name as name, f.follow_up_date, (f.follow_up_date < current_date) as overdue
      from lead_follow_ups f
      join leads l on l.id = f.lead_id and l.deleted_at is null
      where f.tenant_id = ${tenantId} and f.status = 'PENDING' and f.follow_up_date <= current_date
      order by f.follow_up_date asc
      limit ${limit}
    `);
    const overdue = rows.rows.filter((r) => r.overdue).length;
    return {
      answer:
        rows.rows.length === 0
          ? 'Nothing is overdue or due today — the follow-up list is clear.'
          : `${plural(rows.rows.length, 'follow-up needs', 'follow-ups need')} attention${overdue > 0 ? `, ${overdue} of them overdue` : ''}.`,
      rows: rows.rows.map((r) => ({
        id: r.id,
        label: r.name,
        value: r.overdue ? `overdue since ${r.follow_up_date}` : `due today`,
        href: `/leads/${r.id}`,
      })),
      source: 'Pending follow-ups dated today or earlier',
    };
  },
};

const pipelineValue: AssistantTool = {
  name: 'pipeline_value',
  example: "What's my pipeline worth?",
  description: 'Total and weighted value of open opportunities, by stage.',
  permission: PERMISSIONS.OPPORTUNITY_VIEW,
  run: async ({ tenantId }) => {
    const rows = await db.execute<{ stage: string; deals: number; value: string; weighted: string }>(sql`
      select coalesce(st.name, 'No stage') as stage,
             count(*)::int as deals,
             coalesce(sum(o.expected_value), 0)::text as value,
             coalesce(sum(o.expected_value * o.probability_percent / 100.0), 0)::text as weighted
      from opportunities o
      left join lead_stages st on st.id = o.stage_id
      where o.tenant_id = ${tenantId} and o.deleted_at is null
        and o.won_at is null and o.lost_at is null
      group by 1, st.sort_order
      order by st.sort_order
    `);
    const total = rows.rows.reduce((s, r) => s + Number(r.value), 0);
    const weighted = rows.rows.reduce((s, r) => s + Number(r.weighted), 0);
    return {
      answer: `Your open pipeline is ${money(total)} across ${plural(
        rows.rows.reduce((s, r) => s + Number(r.deals), 0),
        'deal',
        'deals',
      )}, or ${money(weighted)} weighted by each deal's own probability.`,
      rows: rows.rows.map((r) => ({ label: r.stage, value: `${r.deals} · ${money(Number(r.value))}` })),
      source: 'Open opportunities grouped by stage',
    };
  },
};

const dealsClosingSoon: AssistantTool = {
  name: 'deals_closing_soon',
  example: 'Which deals close this month?',
  description: 'Open opportunities with an expected closing date in the next 30 days.',
  permission: PERMISSIONS.OPPORTUNITY_VIEW,
  run: async ({ tenantId, limit }) => {
    const rows = await db.execute<{ id: string; name: string; value: string; closing: string }>(sql`
      select o.id, o.opportunity_name as name, o.expected_value::text as value, o.expected_closing_date::text as closing
      from opportunities o
      where o.tenant_id = ${tenantId} and o.deleted_at is null
        and o.won_at is null and o.lost_at is null
        and o.expected_closing_date between current_date and current_date + interval '30 days'
      order by o.expected_closing_date asc
      limit ${limit}
    `);
    const total = rows.rows.reduce((s, r) => s + Number(r.value), 0);
    return {
      answer:
        rows.rows.length === 0
          ? 'No open deals have an expected closing date in the next 30 days.'
          : `${plural(rows.rows.length, 'deal is', 'deals are')} expected to close in the next 30 days, worth ${money(total)}.`,
      rows: rows.rows.map((r) => ({ id: r.id, label: r.name, value: `${money(Number(r.value))} · ${r.closing}`, href: `/crm/opportunities/${r.id}` })),
      source: 'Open opportunities closing within 30 days',
    };
  },
};

const winRate: AssistantTool = {
  name: 'win_rate',
  example: "What's my win rate?",
  description: 'Won versus lost deals, and the resulting win rate.',
  permission: PERMISSIONS.OPPORTUNITY_VIEW,
  run: async ({ tenantId }) => {
    const [row] = (
      await db.execute<{ won: number; lost: number; won_value: string }>(sql`
        select
          count(*) filter (where won_at is not null)::int as won,
          count(*) filter (where lost_at is not null)::int as lost,
          coalesce(sum(closed_value) filter (where won_at is not null), 0)::text as won_value
        from opportunities
        where tenant_id = ${tenantId} and deleted_at is null and (won_at is not null or lost_at is not null)
      `)
    ).rows;
    const won = Number(row?.won ?? 0);
    const lost = Number(row?.lost ?? 0);
    const closed = won + lost;
    if (closed === 0) return { answer: 'No deals have been closed yet, so there is no win rate to report.', source: 'Closed opportunities' };
    return {
      answer: `You have won ${won} of ${closed} closed deals — a ${Math.round((won / closed) * 100)}% win rate, worth ${money(Number(row?.won_value ?? 0))}.`,
      rows: [
        { label: 'Won', value: String(won) },
        { label: 'Lost', value: String(lost) },
      ],
      source: 'All closed opportunities',
    };
  },
};

const topScoredLeads: AssistantTool = {
  name: 'top_scored_leads',
  example: 'Which leads should I call first?',
  description: 'The highest AI-scored open leads, with the recommended next action.',
  permission: PERMISSIONS.AI_VIEW,
  run: async ({ tenantId, limit }) => {
    const rows = await db.execute<{ id: string; name: string; score: number; action: string }>(sql`
      select l.id, l.lead_name as name, p.score, p.recommended_action as action
      from ai_predictions p
      join leads l on l.id = p.entity_id and l.deleted_at is null
      left join lead_statuses s on s.id = l.lead_status_id
      where p.tenant_id = ${tenantId} and p.entity_type = 'LEAD' and p.expires_at is null
        and ${OPEN_LEAD_SQL}
      order by p.score desc nulls last
      limit ${limit}
    `);
    return {
      answer:
        rows.rows.length === 0
          ? 'No open leads have been scored yet. Scores appear as leads are opened or listed.'
          : `Here are your ${rows.rows.length} highest-scoring open leads.`,
      rows: rows.rows.map((r) => ({ id: r.id, label: r.name, value: `${r.score}/100 · ${r.action}`, href: `/leads/${r.id}` })),
      source: 'AI predictions on open leads',
    };
  },
};

const dealsAtRisk: AssistantTool = {
  name: 'deals_at_risk',
  example: 'Which deals are at risk?',
  description: 'Open deals the AI has flagged as high or critical risk.',
  permission: PERMISSIONS.AI_VIEW,
  run: async ({ tenantId, limit }) => {
    const rows = await db.execute<{ id: string; name: string; risk: string; value: string; reason: string }>(sql`
      select o.id, o.opportunity_name as name, p.risk_level as risk,
             o.expected_value::text as value, p.recommended_reason as reason
      from ai_predictions p
      join opportunities o on o.id = p.entity_id and o.deleted_at is null
      where p.tenant_id = ${tenantId} and p.entity_type = 'OPPORTUNITY' and p.expires_at is null
        and o.won_at is null and o.lost_at is null
        and p.risk_level in ('HIGH', 'CRITICAL')
      order by o.expected_value desc nulls last
      limit ${limit}
    `);
    return {
      answer:
        rows.rows.length === 0
          ? 'No open deals are currently flagged as at risk.'
          : `${plural(rows.rows.length, 'deal is', 'deals are')} flagged as at risk.`,
      rows: rows.rows.map((r) => ({ id: r.id, label: r.name, value: `${r.risk} · ${money(Number(r.value))} · ${r.reason}`, href: `/crm/opportunities/${r.id}` })),
      source: 'AI predictions on open opportunities',
    };
  },
};

const myWork: AssistantTool = {
  name: 'my_work',
  example: "What's assigned to me?",
  description: 'Open leads and deals assigned to the person asking.',
  permission: PERMISSIONS.LEAD_VIEW,
  run: async ({ tenantId, userId }) => {
    if (!userId) return { answer: 'I could not identify who you are, so I cannot list your own records.', source: 'Assigned records' };
    const [row] = (
      await db.execute<{ leads: number; opps: number; value: string }>(sql`
        select
          (select count(*) from leads l
             left join lead_statuses s on s.id = l.lead_status_id
             where l.tenant_id = ${tenantId} and l.deleted_at is null and l.assigned_to = ${userId}
               and ${OPEN_LEAD_SQL})::int as leads,
          (select count(*) from opportunities o
             where o.tenant_id = ${tenantId} and o.deleted_at is null and o.assigned_to = ${userId}
               and o.won_at is null and o.lost_at is null)::int as opps,
          (select coalesce(sum(o.expected_value), 0) from opportunities o
             where o.tenant_id = ${tenantId} and o.deleted_at is null and o.assigned_to = ${userId}
               and o.won_at is null and o.lost_at is null)::text as value
      `)
    ).rows;
    return {
      answer: `You have ${plural(Number(row?.leads ?? 0), 'open lead', 'open leads')} and ${plural(
        Number(row?.opps ?? 0),
        'open deal',
        'open deals',
      )} assigned to you, worth ${money(Number(row?.value ?? 0))}.`,
      source: 'Records assigned to you',
    };
  },
};

const newLeadsThisMonth: AssistantTool = {
  name: 'new_leads_this_month',
  example: 'How many leads came in this month?',
  description: 'Leads created since the start of the current month, by source.',
  permission: PERMISSIONS.LEAD_VIEW,
  run: async ({ tenantId }) => {
    const rows = await db.execute<{ source: string; n: number }>(sql`
      select coalesce(src.name, 'Not recorded') as source, count(*)::int as n
      from leads l
      left join lead_sources src on src.id = l.lead_source_id
      where l.tenant_id = ${tenantId} and l.deleted_at is null
        and l.created_at >= date_trunc('month', current_date)
      group by 1
      order by n desc
    `);
    const total = rows.rows.reduce((s, r) => s + Number(r.n), 0);
    return {
      answer: `${plural(total, 'lead has', 'leads have')} been created this month.`,
      rows: rows.rows.map((r) => ({ label: r.source, value: String(r.n) })),
      source: 'Leads created since the start of this month',
    };
  },
};

const customerCount: AssistantTool = {
  name: 'customer_count',
  example: 'How many customers do we have?',
  description: 'Active customer accounts.',
  permission: PERMISSIONS.CUSTOMER_VIEW,
  run: async ({ tenantId }) => {
    const [row] = (
      await db.execute<{ n: number; recent: number }>(sql`
        select count(*)::int as n,
               count(*) filter (where created_at >= current_date - interval '30 days')::int as recent
        from customers where tenant_id = ${tenantId} and deleted_at is null
      `)
    ).rows;
    return {
      answer: `You have ${plural(Number(row?.n ?? 0), 'customer account', 'customer accounts')}, ${Number(row?.recent ?? 0)} added in the last 30 days.`,
      source: 'Customer accounts',
    };
  },
};

/** The whitelist. Nothing outside this array can ever be executed. */
export const ASSISTANT_TOOLS: AssistantTool[] = [
  leadCountByTemperature,
  leadsNeedingFollowUp,
  pipelineValue,
  dealsClosingSoon,
  winRate,
  topScoredLeads,
  dealsAtRisk,
  myWork,
  newLeadsThisMonth,
  customerCount,
];

export function findTool(name: string): AssistantTool | undefined {
  return ASSISTANT_TOOLS.find((t) => t.name === name);
}
