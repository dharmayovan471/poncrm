import { hasPermission } from '../../middleware/require-permission';
import { routeIntent } from './intent-router';
import { ASSISTANT_TOOLS, type ToolResult } from './tools';

/**
 * The assistant orchestrator.
 *
 * Four rules hold here without exception:
 *  1. `tenantId` comes from the authenticated request, never from the question.
 *  2. Only a whitelisted tool can run; an unmatched question runs nothing.
 *  3. A tool the asker lacks permission for is refused, not silently answered —
 *     the assistant must never become a way around the UI's own access rules.
 *  4. Nothing the asker typed is ever interpolated into a query.
 */

export interface AssistantAnswer {
  matched: boolean;
  tool: string | null;
  answer: string;
  rows?: ToolResult['rows'];
  source?: string;
  confidence: number;
  /** What to offer when nothing matched, so a dead end still moves the user forward. */
  suggestions?: string[];
}

/** Suggestions filtered to what this particular user is allowed to ask. */
export function listAllowedSuggestions(): Array<{ tool: string; example: string; description: string }> {
  return ASSISTANT_TOOLS.filter((t) => hasPermission(t.permission)).map((t) => ({
    tool: t.name,
    example: t.example,
    description: t.description,
  }));
}

export async function ask(tenantId: string, userId: string | null, question: string): Promise<AssistantAnswer> {
  const routed = routeIntent(question);

  if (!routed) {
    return {
      matched: false,
      tool: null,
      confidence: 0,
      answer: "I don't know how to answer that one yet. Here are the things I can look up:",
      suggestions: listAllowedSuggestions().map((s) => s.example),
    };
  }

  // Permission is checked against the *matched tool*, not the module as a whole,
  // so a user who can see leads but not deals gets lead answers and a refusal
  // for deal questions.
  if (!hasPermission(routed.tool.permission)) {
    return {
      matched: false,
      tool: routed.tool.name,
      confidence: routed.confidence,
      answer: 'That question is about data your account cannot access, so I have not looked it up.',
      suggestions: listAllowedSuggestions().map((s) => s.example),
    };
  }

  const result = await routed.tool.run({ tenantId, userId, limit: routed.limit });

  return {
    matched: true,
    tool: routed.tool.name,
    confidence: routed.confidence,
    answer: result.answer,
    rows: result.rows,
    source: result.source,
  };
}
