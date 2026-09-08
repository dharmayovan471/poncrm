import { sql } from 'drizzle-orm';
import { db } from '../db';

/**
 * Finds records that look like the same real-world person or company entered
 * twice.
 *
 * Matching is deterministic — normalise, then compare exactly. No fuzzy string
 * distance, which means it will not catch "Rajesh Kumar" against "Rajesh Kumr".
 * That is a conscious limit: real fuzzy matching needs the `pg_trgm` extension,
 * which is available on the database server but not installed, and installing an
 * extension on a production database is not a decision to take silently. What is
 * here works today with no database change and no false-positive risk from a
 * similarity threshold nobody tuned.
 *
 * Detection only. Nothing here merges or deletes: a merge has to reassign
 * follow-ups, opportunities, notes and attachments, and getting that wrong
 * destroys history. The screen links to both records and lets a human decide.
 */

export type DuplicateEntity = 'LEAD' | 'CUSTOMER';

export interface DuplicateRecord {
  id: string;
  name: string;
  reference: string;
  detail: string | null;
  createdAt: Date;
}

export interface DuplicateGroup {
  /** Which rule matched — `email`, `mobile`, `name`, `gst`, `pan`. */
  rule: string;
  ruleLabel: string;
  /** The shared value, shown so the user can see *why* these were grouped. */
  value: string;
  /**
   * HIGH for a shared unique identifier (email, phone, GST, PAN) — those are
   * near-certain. MEDIUM for a name match, which legitimately recurs.
   */
  confidence: 'HIGH' | 'MEDIUM';
  records: DuplicateRecord[];
}

export interface DuplicateReport {
  entityType: DuplicateEntity;
  groups: DuplicateGroup[];
  /** Distinct records caught by at least one rule. */
  affectedRecords: number;
  /** True when the result was cut short by `limit`, so the UI can say so. */
  truncated: boolean;
}

/** Strips everything but letters and digits, so "A.B.C. Pvt. Ltd" and "abc pvt ltd" collide. */
const NORMALISED_NAME = (column: string) => sql`lower(regexp_replace(${sql.raw(column)}, '[^a-zA-Z0-9]', '', 'g'))`;

/** Indian mobile numbers are entered with and without +91, spaces and dashes. */
const NORMALISED_PHONE = (column: string) => sql`right(regexp_replace(${sql.raw(column)}, '[^0-9]', '', 'g'), 10)`;

interface RuleSpec {
  rule: string;
  ruleLabel: string;
  confidence: 'HIGH' | 'MEDIUM';
  /** The normalised expression records are grouped by. */
  key: ReturnType<typeof sql>;
  /** Rows that cannot participate (empty/too short to be meaningful). */
  guard: ReturnType<typeof sql>;
}

const LEAD_RULES: RuleSpec[] = [
  {
    rule: 'email',
    ruleLabel: 'Same email address',
    confidence: 'HIGH',
    key: sql`lower(trim(t.email))`,
    guard: sql`t.email is not null and trim(t.email) <> ''`,
  },
  {
    rule: 'mobile',
    ruleLabel: 'Same mobile number',
    confidence: 'HIGH',
    key: NORMALISED_PHONE('t.mobile'),
    guard: sql`t.mobile is not null and length(regexp_replace(t.mobile, '[^0-9]', '', 'g')) >= 10`,
  },
  {
    rule: 'name',
    ruleLabel: 'Same name at the same company',
    confidence: 'MEDIUM',
    key: sql`${NORMALISED_NAME('t.lead_name')} || '|' || ${NORMALISED_NAME('t.company_name')}`,
    guard: sql`t.company_name is not null and trim(t.company_name) <> '' and length(regexp_replace(t.lead_name, '[^a-zA-Z0-9]', '', 'g')) > 2`,
  },
];

const CUSTOMER_RULES: RuleSpec[] = [
  {
    rule: 'gst',
    ruleLabel: 'Same GST number',
    confidence: 'HIGH',
    key: sql`upper(trim(t.gst_number))`,
    guard: sql`t.gst_number is not null and trim(t.gst_number) <> ''`,
  },
  {
    rule: 'pan',
    ruleLabel: 'Same PAN',
    confidence: 'HIGH',
    key: sql`upper(trim(t.pan_number))`,
    guard: sql`t.pan_number is not null and trim(t.pan_number) <> ''`,
  },
  {
    rule: 'email',
    ruleLabel: 'Same email address',
    confidence: 'HIGH',
    key: sql`lower(trim(t.email))`,
    guard: sql`t.email is not null and trim(t.email) <> ''`,
  },
  {
    rule: 'mobile',
    ruleLabel: 'Same mobile number',
    confidence: 'HIGH',
    key: NORMALISED_PHONE('t.mobile'),
    guard: sql`t.mobile is not null and length(regexp_replace(t.mobile, '[^0-9]', '', 'g')) >= 10`,
  },
  {
    rule: 'name',
    ruleLabel: 'Same account name',
    confidence: 'MEDIUM',
    key: NORMALISED_NAME('t.customer_name'),
    guard: sql`length(regexp_replace(t.customer_name, '[^a-zA-Z0-9]', '', 'g')) > 2`,
  },
];

interface EntityShape {
  table: string;
  nameColumn: string;
  referenceColumn: string;
  detailColumn: string;
  rules: RuleSpec[];
}

const SHAPES: Record<DuplicateEntity, EntityShape> = {
  LEAD: { table: 'leads', nameColumn: 'lead_name', referenceColumn: 'lead_number', detailColumn: 'company_name', rules: LEAD_RULES },
  CUSTOMER: {
    table: 'customers',
    nameColumn: 'customer_name',
    referenceColumn: 'customer_code',
    detailColumn: 'company_name',
    rules: CUSTOMER_RULES,
  },
};

export async function findDuplicates(tenantId: string, entityType: DuplicateEntity, limit = 50): Promise<DuplicateReport> {
  const shape = SHAPES[entityType];
  const groups: DuplicateGroup[] = [];

  for (const rule of shape.rules) {
    // One query per rule: group by the normalised key, keep only keys with more
    // than one row, and carry the members back as JSON so a group costs a single
    // round trip rather than one per member.
    const rows = await db.execute<{ value: string; members: DuplicateRecord[] }>(sql`
      select
        key as value,
        json_agg(json_build_object(
          'id', id,
          'name', name,
          'reference', reference,
          'detail', detail,
          'createdAt', created_at
        ) order by created_at) as members
      from (
        select
          ${rule.key} as key,
          t.id,
          t.${sql.raw(shape.nameColumn)} as name,
          t.${sql.raw(shape.referenceColumn)} as reference,
          t.${sql.raw(shape.detailColumn)} as detail,
          t.created_at
        from ${sql.raw(shape.table)} t
        where t.tenant_id = ${tenantId} and t.deleted_at is null and ${rule.guard}
      ) x
      group by key
      having count(*) > 1
      order by count(*) desc, key
      limit ${limit + 1}
    `);

    for (const row of rows.rows.slice(0, limit)) {
      groups.push({
        rule: rule.rule,
        ruleLabel: rule.ruleLabel,
        value: row.value,
        confidence: rule.confidence,
        records: row.members,
      });
    }
  }

  // Highest-confidence, largest groups first — the ones worth acting on.
  groups.sort((a, b) => {
    if (a.confidence !== b.confidence) return a.confidence === 'HIGH' ? -1 : 1;
    return b.records.length - a.records.length;
  });

  const affected = new Set<string>();
  for (const g of groups) for (const r of g.records) affected.add(r.id);

  return {
    entityType,
    groups: groups.slice(0, limit),
    affectedRecords: affected.size,
    truncated: groups.length > limit,
  };
}
