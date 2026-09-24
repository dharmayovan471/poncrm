import type { TemplateCondition } from '../constants/document-template';

/**
 * Evaluates a section's or column's visibility rule (spec §18).
 *
 * Deliberately a small closed set of operators over a flat value bag rather
 * than anything that evaluates user-supplied expressions: a template is edited
 * by an administrator but rendered on the server against real customer data,
 * so there must be no path from a saved template to arbitrary execution.
 */

export type TemplateValue = string | number | boolean | null | undefined;
export type TemplateContext = Record<string, TemplateValue>;

/** Empty string, null, undefined, NaN and an empty array all count as "no value". */
function hasValue(v: TemplateValue): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (typeof v === 'number') return !Number.isNaN(v);
  return true;
}

function toNumber(v: TemplateValue): number | null {
  if (typeof v === 'number') return Number.isNaN(v) ? null : v;
  if (typeof v === 'string' && v.trim() !== '') {
    // Tolerate figures that arrive formatted — "1,29,420.00" is still a number.
    const n = Number(v.replace(/,/g, ''));
    return Number.isNaN(n) ? null : n;
  }
  return null;
}

function looseEquals(a: TemplateValue, b: string | number | null | undefined): boolean {
  const an = toNumber(a);
  const bn = toNumber(b as TemplateValue);
  if (an !== null && bn !== null) return an === bn;
  return String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
}

/**
 * `true` when the guarded element should be rendered. A missing or malformed
 * rule shows the element: a template that silently hides a section because its
 * rule no longer parses is worse than one that prints too much.
 */
export function evaluateTemplateCondition(condition: TemplateCondition | null | undefined, context: TemplateContext): boolean {
  if (!condition || !condition.field) return true;

  const actual = context[condition.field];

  switch (condition.operator) {
    case 'EXISTS':
      return hasValue(actual);
    case 'NOT_EXISTS':
      return !hasValue(actual);
    case 'IS_TRUE':
      return actual === true || String(actual).toLowerCase() === 'true' || String(actual).toLowerCase() === 'yes';
    case 'IS_FALSE':
      return !(actual === true || String(actual).toLowerCase() === 'true' || String(actual).toLowerCase() === 'yes');
    case 'EQ':
      return looseEquals(actual, condition.value);
    case 'NE':
      return !looseEquals(actual, condition.value);
    case 'GT': {
      const a = toNumber(actual);
      const b = toNumber(condition.value as TemplateValue);
      return a !== null && b !== null && a > b;
    }
    case 'LT': {
      const a = toNumber(actual);
      const b = toNumber(condition.value as TemplateValue);
      return a !== null && b !== null && a < b;
    }
    default:
      return true;
  }
}

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

/**
 * Substitutes `{{Token}}` placeholders from the context.
 *
 * An unknown token renders as an empty string rather than being left on the
 * page — a customer should never receive a document with `{{BankIfsc}}` printed
 * on it because a field was not filled in.
 */
export function renderTemplateText(body: string | null | undefined, context: TemplateContext): string {
  if (!body) return '';
  return body.replace(PLACEHOLDER, (_match, token: string) => {
    const value = context[token];
    return hasValue(value) ? String(value) : '';
  });
}

/** Every distinct token referenced by a body string, for the designer's "fields used" hint. */
export function extractTemplateTokens(body: string | null | undefined): string[] {
  if (!body) return [];
  const found = new Set<string>();
  for (const match of body.matchAll(PLACEHOLDER)) {
    if (match[1]) found.add(match[1]);
  }
  return [...found];
}
