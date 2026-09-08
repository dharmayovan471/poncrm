import { ASSISTANT_TOOLS, type AssistantTool } from './tools';

/**
 * Maps a typed question onto one of the whitelisted tools.
 *
 * Deliberately deterministic: scored keyword matching, no model, no network, no
 * cost. This is the layer a self-hosted LLM would replace later — it would take
 * the question and return a tool *name*, and everything downstream (the tools,
 * the tenant scoping, the permission checks) would be untouched. Keeping the
 * boundary here is what makes the LLM an optional upgrade rather than a
 * dependency, and what stops it from ever reaching the database.
 */

interface IntentRule {
  tool: string;
  /** Every term is worth one point; `all` terms must be present for the rule to apply at all. */
  any: string[];
  all?: string[];
  /** Nudges a rule ahead of another that would otherwise tie. */
  weight?: number;
}

const RULES: IntentRule[] = [
  { tool: 'lead_count_by_temperature', any: ['hot', 'warm', 'cold', 'temperature'], all: [], weight: 2 },
  { tool: 'lead_count_by_temperature', any: ['how many leads', 'lead count', 'number of leads', 'total leads'] },

  { tool: 'leads_needing_follow_up', any: ['follow up', 'follow-up', 'followup', 'overdue', 'due today', 'chase', 'call back'], weight: 2 },

  { tool: 'pipeline_value', any: ['pipeline', 'forecast value', 'worth', 'value by stage', 'weighted'], weight: 2 },

  { tool: 'deals_closing_soon', any: ['closing', 'close this month', 'closing soon', 'due to close', 'expected close'], weight: 2 },

  { tool: 'win_rate', any: ['win rate', 'won', 'lost', 'conversion rate', 'success rate'], weight: 2 },

  { tool: 'top_scored_leads', any: ['best lead', 'top lead', 'call first', 'prioritise', 'prioritize', 'highest scor', 'which leads should', 'hottest'], weight: 3 },

  { tool: 'deals_at_risk', any: ['at risk', 'risky', 'slipping', 'in trouble', 'losing', 'danger'], weight: 3 },

  { tool: 'my_work', any: ['assigned to me', 'my leads', 'my deals', 'my pipeline', 'mine', 'my work'], weight: 3 },

  { tool: 'new_leads_this_month', any: ['this month', 'new leads', 'came in', 'created this'], weight: 1 },

  { tool: 'customer_count', any: ['customer', 'account', 'client'], weight: 1 },
];

export interface RoutedIntent {
  tool: AssistantTool;
  confidence: number;
  limit: number;
}

/** Pulls a "top 5" / "first 3" out of the question, so the asker controls the size. */
function extractLimit(question: string): number {
  const match = question.match(/\b(?:top|first|show me|list)\s+(\d{1,2})\b/) ?? question.match(/\b(\d{1,2})\s+(?:leads|deals|opportunities)\b/);
  const parsed = match ? Number(match[1]) : NaN;
  if (!Number.isFinite(parsed)) return 5;
  return Math.min(20, Math.max(1, parsed));
}

export function routeIntent(rawQuestion: string): RoutedIntent | null {
  const question = rawQuestion.toLowerCase().trim();
  if (question.length === 0) return null;

  const scores = new Map<string, number>();
  for (const rule of RULES) {
    if (rule.all && rule.all.length > 0 && !rule.all.every((term) => question.includes(term))) continue;
    const hits = rule.any.filter((term) => question.includes(term)).length;
    if (hits === 0) continue;
    const score = hits * (rule.weight ?? 1);
    scores.set(rule.tool, Math.max(scores.get(rule.tool) ?? 0, score));
  }

  if (scores.size === 0) return null;

  const [bestName, bestScore] = [...scores.entries()].sort((a, b) => b[1] - a[1])[0]!;
  const tool = ASSISTANT_TOOLS.find((t) => t.name === bestName);
  if (!tool) return null;

  return { tool, confidence: Math.min(100, bestScore * 25), limit: extractLimit(question) };
}
